import type { AuditStatus, AuditType, ChecklistResult, FindingType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { STANDARDS, type Standard } from "@/config/navigation";
import { todayInZone } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import {
  nextCode,
  orgTimezone,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { CHECKLIST_TEMPLATES, type ChecklistTemplate } from "./checklists";
import { checklistScore, findingNeedsCapa } from "./rules";

export const AUDIT_ENTITY = "Audit";
const OPEN_STATES: AuditStatus[] = ["PLANNED", "IN_PROGRESS"];

/** Origen de la CAPA de un hallazgo: inspección (autoridad) o auditoría. */
export const capaSourceFor = (type: AuditType) => (type === "AUTHORITY" ? "INSPECTION" : "AUDIT");

export type AuditFilter = { year?: number; type?: AuditType; status?: AuditStatus };

export function listAudits(db: TenantDb, filter: AuditFilter = {}) {
  const range = filter.year
    ? { gte: new Date(Date.UTC(filter.year, 0, 1)), lt: new Date(Date.UTC(filter.year + 1, 0, 1)) }
    : undefined;
  return db.audit.findMany({
    where: { type: filter.type, status: filter.status, plannedDate: range },
    include: { _count: { select: { findings: true } } },
    orderBy: { plannedDate: "asc" },
    take: 500,
  });
}

export async function getAudit(db: TenantDb, id: string) {
  const audit = await db.audit.findUnique({
    where: { id },
    include: {
      checklist: { orderBy: { position: "asc" } },
      findings: { orderBy: { code: "asc" } },
    },
  });
  if (!audit) return null;
  const findingCodes = audit.findings.map((f) => f.code);
  const [capas, lead, closedBy, process, partner, signatures] = await Promise.all([
    findingCodes.length
      ? db.capa.findMany({
          where: { source: capaSourceFor(audit.type), sourceReference: { in: findingCodes } },
          select: { id: true, code: true, status: true, sourceReference: true },
        })
      : [],
    db.user.findUnique({ where: { id: audit.leadAuditorId }, select: { fullName: true } }),
    audit.closedById
      ? db.user.findUnique({ where: { id: audit.closedById }, select: { fullName: true } })
      : null,
    audit.processId
      ? db.process.findUnique({
          where: { id: audit.processId },
          select: { code: true, name: true },
        })
      : null,
    audit.partnerId
      ? db.partner.findUnique({
          where: { id: audit.partnerId },
          select: { id: true, code: true, name: true },
        })
      : null,
    db.electronicSignature.findMany({
      where: { entityType: AUDIT_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const findings = audit.findings.map((f) => ({
    ...f,
    needsCapa: findingNeedsCapa(f.type),
    capas: capas.filter((c) => c.sourceReference === f.code),
  }));
  return {
    ...audit,
    standards: parseStandards(audit.standards),
    findings,
    lead,
    closedBy,
    process,
    partner,
    signatures,
    liveScore: checklistScore(audit.checklist),
  };
}

export function parseStandards(value: unknown): Standard[] {
  return Array.isArray(value)
    ? value.filter((s): s is Standard => (STANDARDS as readonly string[]).includes(String(s)))
    : [];
}

export type AuditInput = {
  type: AuditType;
  title: string;
  scope: string;
  standards: string[];
  processId?: string | null;
  partnerId?: string | null;
  authority?: string | null;
  plannedDate: string;
  leadAuditorId: string;
  auditTeam?: string | null;
  template?: ChecklistTemplate | null;
};

/** Alta en el plan anual. Una auditoría a proveedor exige el proveedor; una inspección, la autoridad. */
export async function createAudit(ctx: ServiceContext, input: AuditInput) {
  await requirePermission(ctx, "AUDIT_MANAGE");
  const standards = parseStandards(input.standards);
  if (standards.length === 0) throw new ServiceError("standards_required");
  await requireActiveUser(ctx.db, input.leadAuditorId);
  if (input.processId && !(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  let partnerId: string | null = null;
  if (input.type === "SUPPLIER") {
    if (!input.partnerId) throw new ServiceError("partner_required");
    const partner = await ctx.db.partner.findUnique({ where: { id: input.partnerId } });
    if (!partner || partner.type === "CUSTOMER") throw new ServiceError("not_found");
    partnerId = partner.id;
  }
  const authority = input.authority?.trim() || null;
  if (input.type === "AUTHORITY" && !authority) throw new ServiceError("authority_required");
  const plannedDate = await parseDay(ctx, input.plannedDate);
  const data = {
    type: input.type,
    title: requireText(input.title),
    scope: requireText(input.scope, "required_fields", 5),
    standards,
    processId: input.processId || null,
    partnerId,
    authority,
    plannedDate,
    leadAuditorId: input.leadAuditorId,
    auditTeam: input.auditTeam?.trim() || null,
  };
  const template = input.template ? CHECKLIST_TEMPLATES[input.template] : null;
  if (input.template && !template) throw new ServiceError("validation");
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "audit", "AUD");
      const audit = await tx.audit.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          createdById: ctx.actor.id,
          ...data,
        },
      });
      if (template) {
        await tx.auditChecklistItem.createMany({
          data: template.map((item, i) => ({
            organizationId: ctx.actor.organizationId,
            auditId: audit.id,
            position: i + 1,
            section: item.section,
            requirement: item.requirement,
            reference: item.reference ?? null,
          })),
        });
      }
      await logAudit(
        {
          ...auditBase(ctx),
          action: "audit.create",
          entityType: AUDIT_ENTITY,
          entityId: audit.id,
          after: {
            code,
            ...data,
            template: input.template ?? null,
            checklistItems: template?.length ?? 0,
          },
        },
        tx,
      );
      return audit;
    }),
  );
}

/** Solo el auditor líder (o quien gestiona auditorías) ejecuta la auditoría. */
async function requireConductor(ctx: ServiceContext, audit: { leadAuditorId: string }) {
  if (audit.leadAuditorId !== ctx.actor.id && !(await hasPermission(ctx, "AUDIT_MANAGE")))
    throw new ServiceError("forbidden");
}

async function loadAudit(ctx: ServiceContext, id: string, states: AuditStatus[]) {
  const audit = await ctx.db.audit.findUnique({ where: { id } });
  if (!audit) throw new ServiceError("not_found");
  if (!states.includes(audit.status)) throw new ServiceError("invalid_state");
  return audit;
}

export async function startAudit(ctx: ServiceContext, id: string) {
  const audit = await loadAudit(ctx, id, ["PLANNED"]);
  await requireConductor(ctx, audit);
  return ctx.db.$transaction(async (tx) => {
    const startedAt = new Date();
    const updated = await tx.audit.update({
      where: { id },
      data: { status: "IN_PROGRESS", startedAt },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.start",
        entityType: AUDIT_ENTITY,
        entityId: id,
        before: { status: audit.status },
        after: { status: "IN_PROGRESS", startedAt },
      },
      tx,
    );
    return updated;
  });
}

export async function addChecklistItem(
  ctx: ServiceContext,
  auditId: string,
  input: { section: string; requirement: string; reference?: string | null },
) {
  const audit = await loadAudit(ctx, auditId, OPEN_STATES);
  await requireConductor(ctx, audit);
  const data = {
    section: requireText(input.section, "required_fields", 2),
    requirement: requireText(input.requirement, "required_fields", 5),
    reference: input.reference?.trim() || null,
  };
  return ctx.db.$transaction(async (tx) => {
    const last = await tx.auditChecklistItem.findFirst({
      where: { auditId },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const item = await tx.auditChecklistItem.create({
      data: {
        organizationId: ctx.actor.organizationId,
        auditId,
        position: (last?.position ?? 0) + 1,
        ...data,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.checklist_add",
        entityType: AUDIT_ENTITY,
        entityId: auditId,
        after: data,
      },
      tx,
    );
    return item;
  });
}

/** Resultado de un ítem durante la ejecución. Un "no conforme" exige la evidencia observada. */
export async function recordChecklistResult(
  ctx: ServiceContext,
  itemId: string,
  input: { result: ChecklistResult; notes?: string | null },
) {
  const item = await ctx.db.auditChecklistItem.findUnique({ where: { id: itemId } });
  if (!item) throw new ServiceError("not_found");
  const audit = await loadAudit(ctx, item.auditId, ["IN_PROGRESS"]);
  await requireConductor(ctx, audit);
  const notes =
    input.result === "NON_COMPLIANT"
      ? requireText(input.notes, "evidence_required", 3)
      : input.notes?.trim() || null;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.auditChecklistItem.update({
      where: { id: itemId },
      data: { result: input.result, notes },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.checklist_result",
        entityType: AUDIT_ENTITY,
        entityId: audit.id,
        before: { item: item.position, result: item.result, notes: item.notes },
        after: { item: item.position, result: input.result, notes },
      },
      tx,
    );
    return updated;
  });
}

export type FindingInput = {
  type: FindingType;
  requirement?: string | null;
  description: string;
  evidence?: string | null;
};

/** Hallazgo numerado dentro de la auditoría: AUD-2026-0001-H01. */
export async function addFinding(ctx: ServiceContext, auditId: string, input: FindingInput) {
  const audit = await loadAudit(ctx, auditId, ["IN_PROGRESS"]);
  await requireConductor(ctx, audit);
  const data = {
    type: input.type,
    requirement: input.requirement?.trim() || null,
    description: requireText(input.description, "required_fields", 10),
    evidence: input.evidence?.trim() || null,
  };
  if (findingNeedsCapa(input.type) && !data.evidence) throw new ServiceError("evidence_required");
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const n = (await tx.auditFinding.count({ where: { auditId } })) + 1;
      const code = `${audit.code}-H${String(n).padStart(2, "0")}`;
      const finding = await tx.auditFinding.create({
        data: {
          organizationId: ctx.actor.organizationId,
          auditId,
          code,
          recordedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "audit.finding",
          entityType: AUDIT_ENTITY,
          entityId: auditId,
          after: { code, ...data },
        },
        tx,
      );
      return finding;
    }),
  );
}

/**
 * Informe de auditoría firmado por el auditor líder (Elaboró): todos los ítems de la lista evaluados,
 * puntuación calculada y conclusión.
 */
export async function issueReport(
  ctx: ServiceContext,
  id: string,
  input: { performedAt: string; conclusion: string; password: string },
) {
  const audit = await loadAudit(ctx, id, ["IN_PROGRESS"]);
  if (audit.leadAuditorId !== ctx.actor.id) throw new ServiceError("forbidden");
  const checklist = await ctx.db.auditChecklistItem.findMany({ where: { auditId: id } });
  if (checklist.some((i) => i.result === null)) throw new ServiceError("checklist_incomplete");
  const findings = await ctx.db.auditFinding.findMany({
    where: { auditId: id },
    orderBy: { code: "asc" },
  });
  const performedAt = await parseDay(ctx, input.performedAt, { notFuture: true });
  const conclusion = requireText(input.conclusion, "required_fields", 10);
  const score = checklistScore(checklist);
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: AUDIT_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const reportedAt = new Date();
    const updated = await tx.audit.update({
      where: { id },
      data: { status: "REPORTED", performedAt, conclusion, score, reportedAt },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: AUDIT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: audit.code,
          performedAt,
          conclusion,
          score,
          checklist: checklist.map((i) => [i.position, i.result, i.notes]),
          findings: findings.map((f) => [f.code, f.type, f.description]),
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.report",
        entityType: AUDIT_ENTITY,
        entityId: id,
        before: { status: audit.status },
        after: { status: "REPORTED", performedAt, score, findings: findings.length },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Cierre por Garantía de Calidad (Aprobó), distinto del auditor líder: cada hallazgo de no conformidad debe
 * tener al menos una CAPA (origen auditoría o inspección, referencia = código del hallazgo).
 */
export async function closeAudit(
  ctx: ServiceContext,
  id: string,
  input: { comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const audit = await loadAudit(ctx, id, ["REPORTED"]);
  if (audit.leadAuditorId === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const findings = await ctx.db.auditFinding.findMany({ where: { auditId: id } });
  const needing = findings.filter((f) => findingNeedsCapa(f.type)).map((f) => f.code);
  if (needing.length) {
    const capas = await ctx.db.capa.findMany({
      where: {
        source: capaSourceFor(audit.type),
        sourceReference: { in: needing },
        status: { not: "CANCELLED" },
      },
      select: { sourceReference: true },
    });
    const covered = new Set(capas.map((c) => c.sourceReference));
    if (needing.some((c) => !covered.has(c))) throw new ServiceError("capa_required");
  }
  const comment = input.comment?.trim() || null;
  const signer = await verifySigner(ctx, input.password, {
    meaning: "APPROVED",
    entityType: AUDIT_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const closedAt = new Date();
    const updated = await tx.audit.update({
      where: { id },
      data: { status: "CLOSED", closedAt, closedById: ctx.actor.id },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: AUDIT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: audit.code,
          score: audit.score,
          findings: findings.map((f) => f.code),
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.close",
        entityType: AUDIT_ENTITY,
        entityId: id,
        before: { status: audit.status },
        after: { status: "CLOSED" },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}

export async function cancelAudit(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, "AUDIT_MANAGE");
  const audit = await loadAudit(ctx, id, OPEN_STATES);
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.audit.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "audit.cancel",
        entityType: AUDIT_ENTITY,
        entityId: id,
        before: { status: audit.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}

/** Panel del área: avance del plan del año, auditorías atrasadas y hallazgos sin CAPA. */
export async function auditDashboard(ctx: ServiceContext, year: number) {
  const tz = await orgTimezone(ctx);
  const today = todayInZone(tz);
  const audits = await listAudits(ctx.db, { year });
  const active = audits.filter((a) => a.status !== "CANCELLED");
  const overdue = active.filter(
    (a) => a.status === "PLANNED" && a.plannedDate.toISOString().slice(0, 10) < today,
  );
  const findings = await ctx.db.auditFinding.findMany({
    where: {
      type: { in: ["CRITICAL", "MAJOR", "MINOR"] },
      audit: { status: { in: ["IN_PROGRESS", "REPORTED"] } },
    },
    include: { audit: { select: { id: true, code: true, type: true } } },
  });
  const capas = findings.length
    ? await ctx.db.capa.findMany({
        where: {
          sourceReference: { in: findings.map((f) => f.code) },
          status: { not: "CANCELLED" },
        },
        select: { sourceReference: true },
      })
    : [];
  const covered = new Set(capas.map((c) => c.sourceReference));
  return {
    total: active.length,
    closed: active.filter((a) => a.status === "CLOSED").length,
    inProgress: active.filter((a) => a.status === "IN_PROGRESS" || a.status === "REPORTED").length,
    overdue,
    findingsWithoutCapa: findings.filter((f) => !covered.has(f.code)),
  };
}
