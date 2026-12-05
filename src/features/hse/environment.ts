import type {
  ComplianceStatus,
  OperatingCondition,
  WasteCategory,
  WasteDisposal,
} from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { addMonths } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { parseStandards } from "../audits/service";
import {
  nextCode,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { aspectSignificance, validScale } from "./rules";

// ───────────────────────────── Aspectos e impactos ─────────────────────────────

const ASPECT = "EnvironmentalAspect";

export function listAspects(
  db: TenantDb,
  filter: { significant?: boolean; includeInactive?: boolean } = {},
) {
  return db.environmentalAspect.findMany({
    where: { significant: filter.significant, ...(filter.includeInactive ? {} : { active: true }) },
    orderBy: [{ score: "desc" }, { code: "asc" }],
  });
}

export type AspectInput = {
  processId: string;
  activity: string;
  aspect: string;
  impact: string;
  condition: OperatingCondition;
  frequency: number;
  severity: number;
  legalRequirement: boolean;
  controls?: string | null;
  ownerId: string;
};

async function normalizeAspect(ctx: ServiceContext, input: AspectInput) {
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.ownerId);
  if (!validScale(input.frequency) || !validScale(input.severity))
    throw new ServiceError("risk_score_invalid");
  return {
    processId: input.processId,
    activity: requireText(input.activity),
    aspect: requireText(input.aspect),
    impact: requireText(input.impact),
    condition: input.condition,
    frequency: input.frequency,
    severity: input.severity,
    legalRequirement: input.legalRequirement,
    ...aspectSignificance(input.frequency, input.severity, input.legalRequirement),
    controls: input.controls?.trim() || null,
    ownerId: input.ownerId,
  };
}

export async function createAspect(ctx: ServiceContext, input: AspectInput) {
  await requirePermission(ctx, "ENV_MANAGE");
  const data = await normalizeAspect(ctx, input);
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "environmentalAspect", "ASP");
      const a = await tx.environmentalAspect.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          createdById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "aspect.create",
          entityType: ASPECT,
          entityId: a.id,
          after: { code, ...data },
        },
        tx,
      );
      return a;
    }),
  );
}

/** Reevaluación o desactivación con motivo. */
export async function updateAspect(
  ctx: ServiceContext,
  id: string,
  input: AspectInput & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, "ENV_MANAGE");
  const current = await ctx.db.environmentalAspect.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeAspect(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.environmentalAspect.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "aspect.update",
        entityType: ASPECT,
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

// ───────────────────────────── Matriz legal ─────────────────────────────

const LEGAL = "LegalRequirement";

async function canManageLegal(ctx: ServiceContext) {
  if (!(await hasPermission(ctx, "ENV_MANAGE")) && !(await hasPermission(ctx, "OHS_MANAGE")))
    throw new ServiceError("forbidden");
}

export async function listLegalRequirements(db: TenantDb, includeInactive = false) {
  const rows = await db.legalRequirement.findMany({
    where: includeInactive ? {} : { active: true },
    orderBy: [{ status: "desc" }, { code: "asc" }],
  });
  return rows.map((r) => ({ ...r, standards: parseStandards(r.standards) }));
}

export async function getLegalRequirement(db: TenantDb, id: string) {
  const r = await db.legalRequirement.findUnique({
    where: { id },
    include: { evaluations: { orderBy: { evaluatedAt: "desc" } } },
  });
  if (!r) return null;
  const users = await db.user.findMany({
    where: { id: { in: [r.responsibleId, ...r.evaluations.map((e) => e.evaluatedById)] } },
    select: { id: true, fullName: true },
  });
  const name = (uid: string) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...r,
    standards: parseStandards(r.standards),
    responsible: name(r.responsibleId),
    evaluations: r.evaluations.map((e) => ({ ...e, evaluatedBy: name(e.evaluatedById) })),
  };
}

export type LegalInput = {
  title: string;
  issuer: string;
  reference?: string | null;
  requirement: string;
  standards: string[];
  processId?: string | null;
  responsibleId: string;
};

async function normalizeLegal(ctx: ServiceContext, input: LegalInput) {
  if (input.processId && !(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.responsibleId);
  return {
    title: requireText(input.title),
    issuer: requireText(input.issuer, "required_fields", 2),
    reference: input.reference?.trim() || null,
    requirement: requireText(input.requirement, "required_fields", 5),
    standards: parseStandards(input.standards),
    processId: input.processId || null,
    responsibleId: input.responsibleId,
  };
}

export async function createLegalRequirement(ctx: ServiceContext, input: LegalInput) {
  await canManageLegal(ctx);
  const data = await normalizeLegal(ctx, input);
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "legalRequirement", "LEG");
      const r = await tx.legalRequirement.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          createdById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "legal.create",
          entityType: LEGAL,
          entityId: r.id,
          after: { code, ...data },
        },
        tx,
      );
      return r;
    }),
  );
}

export async function updateLegalRequirement(
  ctx: ServiceContext,
  id: string,
  input: LegalInput & { active: boolean },
  reason: string,
) {
  await canManageLegal(ctx);
  const current = await ctx.db.legalRequirement.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeLegal(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.legalRequirement.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "legal.update",
        entityType: LEGAL,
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

/** Evaluación de cumplimiento con evidencia (historial de solo inserción); la siguiente vence a los 12 meses. */
export async function evaluateLegalRequirement(
  ctx: ServiceContext,
  id: string,
  input: {
    evaluatedAt: string;
    status: Exclude<ComplianceStatus, "NOT_EVALUATED">;
    evidence: string;
    actions?: string | null;
  },
) {
  await canManageLegal(ctx);
  const r = await ctx.db.legalRequirement.findUnique({ where: { id } });
  if (!r || !r.active) throw new ServiceError("not_found");
  const evaluatedAt = await parseDay(ctx, input.evaluatedAt, { notFuture: true });
  const evidence = requireText(input.evidence, "evidence_required", 5);
  const actions = input.actions?.trim() || null;
  if (input.status !== "COMPLIANT" && !actions) throw new ServiceError("actions_required");
  return ctx.db.$transaction(async (tx) => {
    const ev = await tx.legalEvaluation.create({
      data: {
        organizationId: ctx.actor.organizationId,
        requirementId: id,
        evaluatedAt,
        status: input.status,
        evidence,
        actions,
        evaluatedById: ctx.actor.id,
      },
    });
    const nextEvaluationDue = addMonths(evaluatedAt, 12);
    await tx.legalRequirement.update({
      where: { id },
      data: { status: input.status, lastEvaluatedAt: evaluatedAt, nextEvaluationDue },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "legal.evaluate",
        entityType: LEGAL,
        entityId: id,
        before: { status: r.status },
        after: { status: input.status, evaluatedAt, evidence, actions, nextEvaluationDue },
      },
      tx,
    );
    return ev;
  });
}

// ───────────────────────────── Residuos ─────────────────────────────

const WASTE = "WasteRecord";
/** Categorías que exigen gestor ambiental autorizado y manifiesto de entrega. */
export const REGULATED_WASTE: WasteCategory[] = ["HAZARDOUS", "PHARMACEUTICAL", "BIOLOGICAL"];

export function listWaste(db: TenantDb, filter: { from?: Date } = {}) {
  return db.wasteRecord.findMany({
    where: { generatedAt: filter.from ? { gte: filter.from } : undefined },
    orderBy: { generatedAt: "desc" },
    take: 500,
  });
}

/** Totales por categoría en el periodo (para el panel y la declaración anual). */
export async function wasteTotals(db: TenantDb, from: Date, to: Date) {
  const rows = await db.wasteRecord.findMany({
    where: { generatedAt: { gte: from, lt: to } },
    select: { category: true, quantity: true, unit: true, status: true },
  });
  const byCategory = new Map<string, { quantity: number; unit: string; stored: number }>();
  for (const r of rows) {
    const key = `${r.category}:${r.unit}`;
    const cur = byCategory.get(key) ?? { quantity: 0, unit: r.unit, stored: 0 };
    cur.quantity += r.quantity;
    if (r.status === "STORED") cur.stored += r.quantity;
    byCategory.set(key, cur);
  }
  return [...byCategory.entries()].map(([k, v]) => ({
    category: k.split(":")[0] as WasteCategory,
    ...v,
  }));
}

export type WasteInput = {
  category: WasteCategory;
  description: string;
  source: string;
  quantity: number;
  unit: string;
  generatedAt: string;
};

export async function createWaste(ctx: ServiceContext, input: WasteInput) {
  await requirePermission(ctx, "ENV_MANAGE");
  if (!(input.quantity > 0)) throw new ServiceError("quantity_invalid");
  const data = {
    category: input.category,
    description: requireText(input.description),
    source: requireText(input.source, "required_fields", 2),
    quantity: input.quantity,
    unit: requireText(input.unit, "required_fields", 1),
    generatedAt: await parseDay(ctx, input.generatedAt, { notFuture: true }),
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "wasteRecord", "RES");
      const w = await tx.wasteRecord.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          recordedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "waste.create",
          entityType: WASTE,
          entityId: w.id,
          after: { code, ...data },
        },
        tx,
      );
      return w;
    }),
  );
}

/**
 * Entrega a un gestor ambiental: los residuos peligrosos, farmacéuticos y biológicos exigen un gestor
 * (prestador de servicio aprobado o condicionado) y el número de manifiesto.
 */
export async function deliverWaste(
  ctx: ServiceContext,
  id: string,
  input: {
    deliveredAt: string;
    disposal: WasteDisposal;
    managerId?: string | null;
    manifestNumber?: string | null;
    certificate?: string | null;
  },
) {
  await requirePermission(ctx, "ENV_MANAGE");
  const w = await ctx.db.wasteRecord.findUnique({ where: { id } });
  if (!w) throw new ServiceError("not_found");
  if (w.status !== "STORED") throw new ServiceError("invalid_state");
  const deliveredAt = await parseDay(ctx, input.deliveredAt, { notFuture: true });
  if (deliveredAt < w.generatedAt) throw new ServiceError("invalid_date");
  const regulated = REGULATED_WASTE.includes(w.category);
  let managerId: string | null = null;
  if (input.managerId) {
    const m = await ctx.db.partner.findUnique({ where: { id: input.managerId } });
    if (!m || m.type !== "SERVICE") throw new ServiceError("not_found");
    if (!["APPROVED", "CONDITIONAL"].includes(m.status))
      throw new ServiceError("manager_not_qualified");
    managerId = m.id;
  }
  const manifestNumber = input.manifestNumber?.trim() || null;
  if (regulated && (!managerId || !manifestNumber)) throw new ServiceError("manifest_required");
  const data = {
    status: "DELIVERED" as const,
    deliveredAt,
    disposal: input.disposal,
    managerId,
    manifestNumber,
    certificate: input.certificate?.trim() || null,
  };
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.wasteRecord.update({ where: { id }, data });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "waste.deliver",
        entityType: WASTE,
        entityId: id,
        before: { status: w.status },
        after: data,
      },
      tx,
    );
    return updated;
  });
}
