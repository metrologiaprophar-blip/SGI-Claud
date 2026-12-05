import type {
  ControlType,
  DrillResult,
  EmergencyType,
  HazardType,
  IncidentStatus,
  IncidentType,
  InjurySeverity,
  ParticipationType,
  PpeCategory,
} from "@prisma/client";
import { Prisma } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { addMonths, zonedDateTime } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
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
import { ohsRisk, requiresAuthorityReport, requiresCapa, validScale } from "./rules";

const OHS = "OHS_MANAGE" as const;

// ───────────────────────────── Simulacros ─────────────────────────────

const DRILL = "EmergencyDrill";

export function listDrills(db: TenantDb) {
  return db.emergencyDrill.findMany({ orderBy: { plannedDate: "desc" }, take: 300 });
}

export async function createDrill(
  ctx: ServiceContext,
  input: {
    type: EmergencyType;
    scenario: string;
    area: string;
    plannedDate: string;
    targetMinutes?: number | null;
    coordinatorId: string;
  },
) {
  await requirePermission(ctx, OHS);
  await requireActiveUser(ctx.db, input.coordinatorId);
  const target = input.targetMinutes ?? null;
  if (target !== null && !(target > 0)) throw new ServiceError("validation");
  const data = {
    type: input.type,
    scenario: requireText(input.scenario, "required_fields", 5),
    area: requireText(input.area, "required_fields", 2),
    plannedDate: await parseDay(ctx, input.plannedDate),
    targetMinutes: target,
    coordinatorId: input.coordinatorId,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "emergencyDrill", "EMG");
      const d = await tx.emergencyDrill.create({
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
          action: "drill.create",
          entityType: DRILL,
          entityId: d.id,
          after: { code, ...data },
        },
        tx,
      );
      return d;
    }),
  );
}

/** Registro de la ejecución y evaluación del simulacro. Un resultado no satisfactorio exige mejoras. */
export async function recordDrill(
  ctx: ServiceContext,
  id: string,
  input: {
    executedAt: string;
    participants: number;
    responseMinutes?: number | null;
    result: DrillResult;
    observations: string;
    improvements?: string | null;
  },
) {
  await requirePermission(ctx, OHS);
  const d = await ctx.db.emergencyDrill.findUnique({ where: { id } });
  if (!d) throw new ServiceError("not_found");
  if (d.status !== "PLANNED") throw new ServiceError("invalid_state");
  if (!Number.isInteger(input.participants) || input.participants < 1)
    throw new ServiceError("validation");
  const improvements = input.improvements?.trim() || null;
  if (input.result !== "SATISFACTORY" && !improvements) throw new ServiceError("actions_required");
  const data = {
    status: "EXECUTED" as const,
    executedAt: await parseDay(ctx, input.executedAt, { notFuture: true }),
    participants: input.participants,
    responseMinutes: input.responseMinutes ?? null,
    result: input.result,
    observations: requireText(input.observations, "required_fields", 5),
    improvements,
  };
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.emergencyDrill.update({ where: { id }, data });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "drill.execute",
        entityType: DRILL,
        entityId: id,
        before: { status: d.status },
        after: data,
      },
      tx,
    );
    return updated;
  });
}

export async function cancelDrill(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, OHS);
  const d = await ctx.db.emergencyDrill.findUnique({ where: { id } });
  if (!d) throw new ServiceError("not_found");
  if (d.status !== "PLANNED") throw new ServiceError("invalid_state");
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.emergencyDrill.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "drill.cancel",
        entityType: DRILL,
        entityId: id,
        before: { status: d.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}

// ───────────────────────────── IPERC ─────────────────────────────

const HAZARD = "HazardAssessment";

export function listHazards(db: TenantDb, includeInactive = false) {
  return db.hazardAssessment.findMany({
    where: includeInactive ? {} : { active: true },
    orderBy: [{ score: "desc" }, { code: "asc" }],
  });
}

export type HazardInput = {
  processId: string;
  activity: string;
  routine: boolean;
  hazardType: HazardType;
  hazard: string;
  risk: string;
  probability: number;
  severity: number;
  existingControls?: string | null;
  controlType?: ControlType | null;
  proposedControls?: string | null;
  residualProbability?: number | null;
  residualSeverity?: number | null;
  ownerId: string;
};

async function normalizeHazard(ctx: ServiceContext, input: HazardInput) {
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.ownerId);
  if (!validScale(input.probability) || !validScale(input.severity))
    throw new ServiceError("risk_score_invalid");
  const rp = input.residualProbability ?? null;
  const rs = input.residualSeverity ?? null;
  if ((rp === null) !== (rs === null) || (rp !== null && (!validScale(rp) || !validScale(rs!))))
    throw new ServiceError("risk_score_invalid");
  const { score, level } = ohsRisk(input.probability, input.severity);
  const proposedControls = input.proposedControls?.trim() || null;
  // Un riesgo importante o intolerable exige controles propuestos (jerarquía de controles).
  if (
    (level === "IMPORTANT" || level === "INTOLERABLE") &&
    (!proposedControls || !input.controlType)
  )
    throw new ServiceError("controls_required");
  return {
    processId: input.processId,
    activity: requireText(input.activity),
    routine: input.routine,
    hazardType: input.hazardType,
    hazard: requireText(input.hazard),
    risk: requireText(input.risk),
    probability: input.probability,
    severity: input.severity,
    score,
    level,
    existingControls: input.existingControls?.trim() || null,
    controlType: input.controlType ?? null,
    proposedControls,
    residualProbability: rp,
    residualSeverity: rs,
    residualLevel: rp !== null ? ohsRisk(rp, rs!).level : null,
    ownerId: input.ownerId,
  };
}

export async function createHazard(ctx: ServiceContext, input: HazardInput) {
  await requirePermission(ctx, OHS);
  const data = await normalizeHazard(ctx, input);
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "hazardAssessment", "IPR");
      const h = await tx.hazardAssessment.create({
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
          action: "hazard.create",
          entityType: HAZARD,
          entityId: h.id,
          after: { code, ...data },
        },
        tx,
      );
      return h;
    }),
  );
}

export async function updateHazard(
  ctx: ServiceContext,
  id: string,
  input: HazardInput & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, OHS);
  const current = await ctx.db.hazardAssessment.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeHazard(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.hazardAssessment.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "hazard.update",
        entityType: HAZARD,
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

// ───────────────────────────── Incidentes y accidentes ─────────────────────────────

export const INCIDENT_ENTITY = "Incident";

export function listIncidents(db: TenantDb, filter: { status?: IncidentStatus } = {}) {
  return db.incident.findMany({
    where: { status: filter.status },
    orderBy: { occurredAt: "desc" },
    take: 300,
  });
}

export async function getIncident(db: TenantDb, id: string) {
  const i = await db.incident.findUnique({ where: { id } });
  if (!i) return null;
  const ids = [i.reportedById, i.investigatorId, i.closedById].filter((x): x is string => !!x);
  const [users, process, capas, signatures] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    db.process.findUnique({ where: { id: i.processId }, select: { code: true, name: true } }),
    db.capa.findMany({
      where: { source: "INCIDENT", sourceReference: i.code },
      select: { id: true, code: true, status: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: INCIDENT_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...i,
    process,
    capas,
    signatures,
    reportedBy: name(i.reportedById),
    investigator: name(i.investigatorId),
    closedBy: name(i.closedById),
    needsAuthorityReport: requiresAuthorityReport(i.type, i.severity),
    needsCapa: requiresCapa(i.type, i.severity),
  };
}

export type IncidentInput = {
  type: IncidentType;
  occurredAt: string;
  location: string;
  processId: string;
  description: string;
  affectedPerson?: string | null;
  severity: InjurySeverity;
  lostDays?: number | null;
  immediateActions?: string | null;
};

/** Cualquier persona reporta un incidente (fecha y hora local, nunca futura). */
export async function reportIncident(ctx: ServiceContext, input: IncidentInput) {
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  let occurredAt: Date;
  try {
    occurredAt = zonedDateTime(input.occurredAt, await orgTimezone(ctx));
  } catch {
    throw new ServiceError("invalid_date");
  }
  if (occurredAt.getTime() > Date.now() + 5 * 60_000) throw new ServiceError("date_in_future");
  const lostDays = input.lostDays ?? null;
  if (lostDays !== null && (!Number.isInteger(lostDays) || lostDays < 0))
    throw new ServiceError("validation");
  if (input.severity === "LOST_TIME" && !lostDays) throw new ServiceError("lost_days_required");
  const data = {
    type: input.type,
    occurredAt,
    location: requireText(input.location, "required_fields", 2),
    processId: input.processId,
    description: requireText(input.description, "required_fields", 10),
    affectedPerson: input.affectedPerson?.trim() || null,
    severity: input.severity,
    lostDays,
    immediateActions: input.immediateActions?.trim() || null,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "incident", "INC");
      const i = await tx.incident.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          reportedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "incident.report",
          entityType: INCIDENT_ENTITY,
          entityId: i.id,
          after: { code, ...data },
        },
        tx,
      );
      return i;
    }),
  );
}

async function loadIncident(ctx: ServiceContext, id: string, states: IncidentStatus[]) {
  const i = await ctx.db.incident.findUnique({ where: { id } });
  if (!i) throw new ServiceError("not_found");
  if (!states.includes(i.status)) throw new ServiceError("invalid_state");
  return i;
}

/** SST asigna la investigación. */
export async function assignIncident(ctx: ServiceContext, id: string, investigatorId: string) {
  await requirePermission(ctx, OHS);
  const i = await loadIncident(ctx, id, ["REPORTED"]);
  await requireActiveUser(ctx.db, investigatorId);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.incident.update({
      where: { id },
      data: { status: "INVESTIGATING", investigatorId },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "incident.assign",
        entityType: INCIDENT_ENTITY,
        entityId: id,
        before: { status: i.status },
        after: { status: "INVESTIGATING", investigatorId },
      },
      tx,
    );
    return updated;
  });
}

/** Registro de la notificación a la autoridad (IESS). */
export async function reportIncidentToAuthority(
  ctx: ServiceContext,
  id: string,
  reportedAt: string,
) {
  await requirePermission(ctx, OHS);
  const i = await loadIncident(ctx, id, ["REPORTED", "INVESTIGATING", "PENDING_CLOSURE"]);
  if (i.authorityReportedAt) throw new ServiceError("invalid_state");
  const date = await parseDay(ctx, reportedAt, { notFuture: true });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.incident.update({
      where: { id },
      data: { authorityReportedAt: date },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "incident.authority",
        entityType: INCIDENT_ENTITY,
        entityId: id,
        after: { authorityReportedAt: date },
      },
      tx,
    );
    return updated;
  });
}

/** El investigador registra causas y lecciones y envía al cierre con su firma (Elaboró). */
export async function submitIncidentInvestigation(
  ctx: ServiceContext,
  id: string,
  input: { immediateCauses: string; rootCause: string; lessons?: string | null; password: string },
) {
  const i = await loadIncident(ctx, id, ["INVESTIGATING"]);
  if (i.investigatorId !== ctx.actor.id) throw new ServiceError("forbidden");
  const data = {
    immediateCauses: requireText(input.immediateCauses, "required_fields", 5),
    rootCause: requireText(input.rootCause, "required_fields", 5),
    lessons: input.lessons?.trim() || null,
  };
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: INCIDENT_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.incident.update({
      where: { id },
      data: { ...data, status: "PENDING_CLOSURE" },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: INCIDENT_ENTITY,
      entityId: id,
      contentHash: sha256(JSON.stringify({ code: i.code, ...data })),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "incident.investigate",
        entityType: INCIDENT_ENTITY,
        entityId: id,
        before: { status: i.status },
        after: { status: "PENDING_CLOSURE", ...data },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Cierre firmado por SST (distinto del investigador) o devolución. Exige la notificación a la autoridad cuando
 * corresponde y una CAPA (origen incidente) en accidentes con baja, mortales y enfermedades profesionales.
 */
export async function closeIncident(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, OHS);
  const i = await loadIncident(ctx, id, ["PENDING_CLOSURE"]);
  if (i.investigatorId === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  if (approve) {
    if (requiresAuthorityReport(i.type, i.severity) && !i.authorityReportedAt)
      throw new ServiceError("authority_not_notified");
    if (requiresCapa(i.type, i.severity)) {
      const capas = await ctx.db.capa.count({
        where: { source: "INCIDENT", sourceReference: i.code, status: { not: "CANCELLED" } },
      });
      if (capas === 0) throw new ServiceError("capa_required");
    }
  }
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: INCIDENT_ENTITY,
    entityId: id,
  });
  const status: IncidentStatus = approve ? "CLOSED" : "INVESTIGATING";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.incident.update({
      where: { id },
      data: approve
        ? { status, closeComment: comment, closedById: ctx.actor.id, closedAt: new Date() }
        : { status, closeComment: comment },
    });
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: INCIDENT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: i.code,
          rootCause: i.rootCause,
          immediateCauses: i.immediateCauses,
          decision: status,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "incident.close" : "incident.return",
        entityType: INCIDENT_ENTITY,
        entityId: id,
        before: { status: i.status },
        after: { status },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}

/** Días transcurridos desde el accidente (para el aviso de plazo de notificación). */
export function daysSince(date: Date, now = new Date()) {
  return Math.floor((now.getTime() - date.getTime()) / 86_400_000);
}

// ───────────────────────────── EPP ─────────────────────────────

const PPE = "PpeItem";
export const PPE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;

export function listPpeItems(db: TenantDb) {
  return db.ppeItem.findMany({
    orderBy: { code: "asc" },
    include: { _count: { select: { deliveries: true } } },
  });
}

export async function listPpeDeliveries(db: TenantDb, filter: { userId?: string } = {}) {
  const rows = await db.ppeDelivery.findMany({
    where: { userId: filter.userId },
    include: { item: { select: { code: true, name: true } } },
    orderBy: { deliveredAt: "desc" },
    take: 500,
  });
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, fullName: true },
  });
  return rows.map((r) => ({ ...r, user: users.find((u) => u.id === r.userId)?.fullName ?? null }));
}

export async function createPpeItem(
  ctx: ServiceContext,
  input: {
    code: string;
    name: string;
    category: PpeCategory;
    standardRef?: string | null;
    replacementMonths?: number | null;
  },
) {
  await requirePermission(ctx, OHS);
  const code = input.code.trim().toUpperCase();
  if (!PPE_CODE_PATTERN.test(code)) throw new ServiceError("invalid_ppe_code");
  const months = input.replacementMonths ?? null;
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 120))
    throw new ServiceError("validation");
  const data = {
    name: requireText(input.name),
    category: input.category,
    standardRef: input.standardRef?.trim() || null,
    replacementMonths: months,
  };
  try {
    return await ctx.db.$transaction(async (tx) => {
      const item = await tx.ppeItem.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "ppe.item_create",
          entityType: PPE,
          entityId: item.id,
          after: { code, ...data },
        },
        tx,
      );
      return item;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("ppe_code_taken");
    throw e;
  }
}

/** Entrega de EPP; la reposición vence según el catálogo. */
export async function deliverPpe(
  ctx: ServiceContext,
  input: {
    itemId: string;
    userIds: string[];
    quantity: number;
    size?: string | null;
    deliveredAt: string;
  },
) {
  await requirePermission(ctx, OHS);
  const item = await ctx.db.ppeItem.findUnique({ where: { id: input.itemId } });
  if (!item || !item.active) throw new ServiceError("not_found");
  const userIds = [...new Set(input.userIds.filter(Boolean))];
  if (userIds.length === 0) throw new ServiceError("users_required");
  for (const u of userIds) await requireActiveUser(ctx.db, u);
  if (!Number.isInteger(input.quantity) || input.quantity < 1)
    throw new ServiceError("quantity_invalid");
  const deliveredAt = await parseDay(ctx, input.deliveredAt, { notFuture: true });
  const replacementDue = item.replacementMonths
    ? addMonths(deliveredAt, item.replacementMonths)
    : null;
  return ctx.db.$transaction(async (tx) => {
    for (const userId of userIds) {
      await tx.ppeDelivery.create({
        data: {
          organizationId: ctx.actor.organizationId,
          itemId: item.id,
          userId,
          quantity: input.quantity,
          size: input.size?.trim() || null,
          deliveredAt,
          replacementDue,
          deliveredById: ctx.actor.id,
        },
      });
    }
    await logAudit(
      {
        ...auditBase(ctx),
        action: "ppe.deliver",
        entityType: PPE,
        entityId: item.id,
        after: { users: userIds, quantity: input.quantity, deliveredAt, replacementDue },
      },
      tx,
    );
    return { delivered: userIds.length };
  });
}

/** La persona que recibió el EPP confirma la recepción con su firma (Leído y comprendido). */
export async function acknowledgePpe(ctx: ServiceContext, deliveryId: string, password: string) {
  const d = await ctx.db.ppeDelivery.findUnique({
    where: { id: deliveryId },
    include: { item: true },
  });
  if (!d) throw new ServiceError("not_found");
  if (d.userId !== ctx.actor.id) throw new ServiceError("forbidden");
  if (d.acknowledgedAt) throw new ServiceError("already_acknowledged");
  const signer = await verifySigner(ctx, password, {
    meaning: "READ",
    entityType: "PpeDelivery",
    entityId: deliveryId,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.ppeDelivery.update({
      where: { id: deliveryId },
      data: { acknowledgedAt: new Date() },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "READ",
      entityType: "PpeDelivery",
      entityId: deliveryId,
      contentHash: sha256(
        JSON.stringify({
          item: d.item.code,
          quantity: d.quantity,
          size: d.size,
          deliveredAt: d.deliveredAt,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "ppe.acknowledge",
        entityType: PPE,
        entityId: d.itemId,
        after: { deliveryId },
      },
      tx,
    );
    return updated;
  });
}

// ───────────────────────────── Consulta y participación ─────────────────────────────

const PART = "Participation";

export function listParticipation(db: TenantDb) {
  return db.participation.findMany({ orderBy: { heldAt: "desc" }, take: 300 });
}

/**
 * Registro de participación. Cualquier trabajador envía sugerencias; las reuniones del comité, consultas y
 * charlas las registra SST.
 */
export async function createParticipation(
  ctx: ServiceContext,
  input: {
    type: ParticipationType;
    title: string;
    heldAt: string;
    participants?: string | null;
    summary: string;
    agreements?: string | null;
  },
) {
  if (input.type !== "SUGGESTION") await requirePermission(ctx, OHS);
  const data = {
    type: input.type,
    title: requireText(input.title),
    heldAt: await parseDay(ctx, input.heldAt, { notFuture: true }),
    participants: input.participants?.trim() || null,
    summary: requireText(input.summary, "required_fields", 5),
    agreements: input.agreements?.trim() || null,
    status: input.type === "SUGGESTION" ? ("OPEN" as const) : ("ANSWERED" as const),
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "participation", "PAR");
      const p = await tx.participation.create({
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
          action: "participation.create",
          entityType: PART,
          entityId: p.id,
          after: { code, ...data },
        },
        tx,
      );
      return p;
    }),
  );
}

/** SST responde una sugerencia. */
export async function answerParticipation(ctx: ServiceContext, id: string, response: string) {
  await requirePermission(ctx, OHS);
  const p = await ctx.db.participation.findUnique({ where: { id } });
  if (!p) throw new ServiceError("not_found");
  if (p.status !== "OPEN") throw new ServiceError("invalid_state");
  const text = requireText(response, "required_fields", 5);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.participation.update({
      where: { id },
      data: {
        status: "ANSWERED",
        response: text,
        respondedById: ctx.actor.id,
        respondedAt: new Date(),
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "participation.answer",
        entityType: PART,
        entityId: id,
        before: { status: p.status },
        after: { status: "ANSWERED", response: text },
      },
      tx,
    );
    return updated;
  });
}

/** Panel de Ambiente y SST. */
export async function hseDashboard(db: TenantDb, ctxActorId: string) {
  const now = new Date();
  const [
    significantAspects,
    nonCompliant,
    evaluationsDue,
    wasteStored,
    intolerable,
    openIncidents,
    pendingPpe,
    openSuggestions,
    nextDrill,
  ] = await Promise.all([
    db.environmentalAspect.count({ where: { active: true, significant: true } }),
    db.legalRequirement.count({
      where: { active: true, status: { in: ["NON_COMPLIANT", "PARTIAL"] } },
    }),
    db.legalRequirement.count({
      where: {
        active: true,
        OR: [{ nextEvaluationDue: { lt: now } }, { status: "NOT_EVALUATED" }],
      },
    }),
    db.wasteRecord.count({ where: { status: "STORED" } }),
    db.hazardAssessment.count({
      where: { active: true, level: { in: ["IMPORTANT", "INTOLERABLE"] } },
    }),
    db.incident.count({ where: { status: { not: "CLOSED" } } }),
    db.ppeDelivery.count({ where: { userId: ctxActorId, acknowledgedAt: null } }),
    db.participation.count({ where: { status: "OPEN" } }),
    db.emergencyDrill.findFirst({ where: { status: "PLANNED" }, orderBy: { plannedDate: "asc" } }),
  ]);
  return {
    significantAspects,
    nonCompliant,
    evaluationsDue,
    wasteStored,
    intolerable,
    openIncidents,
    pendingPpe,
    openSuggestions,
    nextDrill,
  };
}

export async function canManageOhs(ctx: ServiceContext) {
  return hasPermission(ctx, OHS);
}
