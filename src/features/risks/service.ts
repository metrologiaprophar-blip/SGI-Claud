import type {
  AssessmentKind,
  RiskCategory,
  RiskLevel,
  RiskStatus,
  RiskTreatment,
} from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import {
  nextCode,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { riskLevel, riskPriority, validScore } from "./rules";

export const RISK_ENTITY = "Risk";

export type RiskFilter = { status?: RiskStatus; level?: RiskLevel; processId?: string };

export function listRisks(db: TenantDb, filter: RiskFilter = {}) {
  return db.risk.findMany({
    where: { status: filter.status, level: filter.level, processId: filter.processId },
    include: { _count: { select: { actions: true } } },
    orderBy: [{ rpn: "desc" }, { code: "asc" }],
    take: 500,
  });
}

/** Mapa de calor severidad × probabilidad de los riesgos no cerrados. */
export async function riskHeatmap(db: TenantDb) {
  const risks = await db.risk.findMany({
    where: { status: { not: "CLOSED" } },
    select: { severity: true, probability: true, level: true },
  });
  const cells = new Map<string, number>();
  for (const r of risks)
    cells.set(
      `${r.severity}:${r.probability}`,
      (cells.get(`${r.severity}:${r.probability}`) ?? 0) + 1,
    );
  return {
    cells,
    byLevel: {
      HIGH: risks.filter((r) => r.level === "HIGH").length,
      MEDIUM: risks.filter((r) => r.level === "MEDIUM").length,
      LOW: risks.filter((r) => r.level === "LOW").length,
    },
  };
}

export async function getRisk(db: TenantDb, id: string) {
  const risk = await db.risk.findUnique({
    where: { id },
    include: {
      assessments: { orderBy: { assessedAt: "desc" } },
      actions: {
        include: { responsible: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!risk) return null;
  const ids = [...new Set([risk.ownerId, ...risk.assessments.map((a) => a.assessedById)])];
  const [users, process] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    db.process.findUnique({ where: { id: risk.processId }, select: { code: true, name: true } }),
  ]);
  const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? null;
  return {
    ...risk,
    owner: name(risk.ownerId),
    process,
    assessments: risk.assessments.map((a) => ({ ...a, assessedBy: name(a.assessedById) })),
  };
}

type Scores = { severity: number; probability: number; detectability: number };

function scored(s: Scores) {
  if (!validScore(s.severity) || !validScore(s.probability) || !validScore(s.detectability))
    throw new ServiceError("risk_score_invalid");
  const { severity, probability, detectability } = s;
  return {
    severity,
    probability,
    detectability,
    rpn: riskPriority(severity, probability, detectability),
    level: riskLevel(severity, probability, detectability),
  };
}

export type RiskInput = Scores & {
  title: string;
  processId: string;
  category: RiskCategory;
  hazard: string;
  effect: string;
  currentControls?: string | null;
  treatment: RiskTreatment;
  ownerId: string;
  reviewDate?: string | null;
  rationale: string;
};

/** Alta con su evaluación inicial (historial de solo inserción). */
export async function createRisk(ctx: ServiceContext, input: RiskInput) {
  await requirePermission(ctx, "RISK_MANAGE");
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.ownerId);
  const score = scored(input);
  const rationale = requireText(input.rationale, "required_fields", 5);
  const data = {
    title: requireText(input.title),
    processId: input.processId,
    category: input.category,
    hazard: requireText(input.hazard, "required_fields", 5),
    effect: requireText(input.effect, "required_fields", 5),
    currentControls: input.currentControls?.trim() || null,
    treatment: input.treatment,
    ownerId: input.ownerId,
    reviewDate: input.reviewDate ? await parseDay(ctx, input.reviewDate, { notPast: true }) : null,
  };
  if (score.level === "HIGH" && data.treatment === "ACCEPT")
    throw new ServiceError("high_risk_not_acceptable");
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "risk", "RSK");
      const risk = await tx.risk.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          createdById: ctx.actor.id,
          ...data,
          ...score,
        },
      });
      await tx.riskAssessment.create({
        data: {
          organizationId: ctx.actor.organizationId,
          riskId: risk.id,
          kind: "INITIAL",
          ...score,
          rationale,
          assessedById: ctx.actor.id,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "risk.create",
          entityType: RISK_ENTITY,
          entityId: risk.id,
          after: { code, ...data, ...score },
        },
        tx,
      );
      return risk;
    }),
  );
}

async function canWork(ctx: ServiceContext, risk: { ownerId: string }) {
  return risk.ownerId === ctx.actor.id || (await hasPermission(ctx, "RISK_MANAGE"));
}

/** Reevaluación o evaluación residual (tras las acciones); actualiza los valores vigentes del riesgo. */
export async function reassessRisk(
  ctx: ServiceContext,
  id: string,
  input: Scores & { kind: Exclude<AssessmentKind, "INITIAL">; rationale: string },
) {
  const risk = await ctx.db.risk.findUnique({ where: { id } });
  if (!risk) throw new ServiceError("not_found");
  if (risk.status === "CLOSED") throw new ServiceError("invalid_state");
  if (!(await canWork(ctx, risk))) throw new ServiceError("forbidden");
  const score = scored(input);
  const rationale = requireText(input.rationale, "required_fields", 5);
  if (score.level === "HIGH" && risk.treatment === "ACCEPT")
    throw new ServiceError("high_risk_not_acceptable");
  return ctx.db.$transaction(async (tx) => {
    await tx.riskAssessment.create({
      data: {
        organizationId: ctx.actor.organizationId,
        riskId: id,
        kind: input.kind,
        ...score,
        rationale,
        assessedById: ctx.actor.id,
      },
    });
    const updated = await tx.risk.update({ where: { id }, data: score });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "risk.assess",
        entityType: RISK_ENTITY,
        entityId: id,
        before: {
          severity: risk.severity,
          probability: risk.probability,
          detectability: risk.detectability,
          rpn: risk.rpn,
          level: risk.level,
        },
        after: { kind: input.kind, ...score },
        reason: rationale,
      },
      tx,
    );
    return updated;
  });
}

export type RiskUpdateInput = Omit<
  RiskInput,
  "severity" | "probability" | "detectability" | "rationale" | "processId"
>;

/** Cambio de datos descriptivos (no de la puntuación) con motivo. */
export async function updateRisk(
  ctx: ServiceContext,
  id: string,
  input: RiskUpdateInput,
  reason: string,
) {
  await requirePermission(ctx, "RISK_MANAGE");
  const risk = await ctx.db.risk.findUnique({ where: { id } });
  if (!risk) throw new ServiceError("not_found");
  if (risk.status === "CLOSED") throw new ServiceError("invalid_state");
  const text = requireText(reason, "reason_required", 3);
  await requireActiveUser(ctx.db, input.ownerId);
  const next = {
    title: requireText(input.title),
    category: input.category,
    hazard: requireText(input.hazard, "required_fields", 5),
    effect: requireText(input.effect, "required_fields", 5),
    currentControls: input.currentControls?.trim() || null,
    treatment: input.treatment,
    ownerId: input.ownerId,
    reviewDate: input.reviewDate ? await parseDay(ctx, input.reviewDate) : null,
  };
  if (risk.level === "HIGH" && next.treatment === "ACCEPT")
    throw new ServiceError("high_risk_not_acceptable");
  const changes = diff(risk, next);
  if (!changes.changed) return risk;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.risk.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "risk.update",
        entityType: RISK_ENTITY,
        entityId: id,
        before: changes.before,
        after: changes.after,
        reason: text,
      },
      tx,
    );
    return updated;
  });
}

/**
 * Seguimiento (MONITORING) o cierre (CLOSED, con motivo). No se cierra con acciones pendientes ni un riesgo
 * alto: primero se trata y se reevalúa.
 */
export async function setRiskStatus(
  ctx: ServiceContext,
  id: string,
  status: Exclude<RiskStatus, "OPEN">,
  reason: string,
) {
  await requirePermission(ctx, "RISK_MANAGE");
  const risk = await ctx.db.risk.findUnique({ where: { id } });
  if (!risk) throw new ServiceError("not_found");
  if (risk.status === "CLOSED" || risk.status === status) throw new ServiceError("invalid_state");
  const text = requireText(reason, "reason_required", 3);
  if (status === "CLOSED") {
    if ((await ctx.db.qualityAction.count({ where: { riskId: id, status: "PENDING" } })) > 0)
      throw new ServiceError("actions_pending");
    if (risk.level === "HIGH") throw new ServiceError("high_risk_not_acceptable");
  }
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.risk.update({
      where: { id },
      data: { status, ...(status === "CLOSED" ? { closedAt: new Date(), closeReason: text } : {}) },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "risk.status",
        entityType: RISK_ENTITY,
        entityId: id,
        before: { status: risk.status },
        after: { status },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}
