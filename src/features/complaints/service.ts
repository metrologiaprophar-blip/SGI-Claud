import type {
  Classification,
  ComplaintCategory,
  ComplaintChannel,
  ComplaintStatus,
} from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import {
  nextCode,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";

export const COMPLAINT_ENTITY = "Complaint";

/** Categorías que obligan a notificar a la autoridad sanitaria (farmacovigilancia, falsificación). */
export const AUTHORITY_CATEGORIES: ComplaintCategory[] = ["ADVERSE_EVENT", "SUSPECTED_COUNTERFEIT"];
/** Días para investigar según clasificación. */
export const COMPLAINT_DUE_DAYS: Record<Classification, number> = {
  CRITICAL: 5,
  MAJOR: 15,
  MINOR: 30,
};

export function listComplaints(
  db: TenantDb,
  filter: { status?: ComplaintStatus; q?: string } = {},
) {
  const q = filter.q?.trim();
  return db.complaint.findMany({
    where: {
      status: filter.status,
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { complainant: { contains: q } },
              { lotNumber: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { receivedAt: "desc" },
    take: 300,
  });
}

export async function getComplaint(db: TenantDb, id: string) {
  const c = await db.complaint.findUnique({ where: { id } });
  if (!c) return null;
  const [product, recordedBy, investigator, capas, signatures] = await Promise.all([
    c.productId
      ? db.product.findUnique({
          where: { id: c.productId },
          select: { id: true, code: true, name: true },
        })
      : null,
    db.user.findUnique({ where: { id: c.recordedById }, select: { fullName: true } }),
    c.investigatorId
      ? db.user.findUnique({
          where: { id: c.investigatorId },
          select: { id: true, fullName: true },
        })
      : null,
    db.capa.findMany({
      where: { source: "COMPLAINT", sourceReference: c.code },
      select: { id: true, code: true, status: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: COMPLAINT_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  return { ...c, product, recordedBy, investigator, capas, signatures };
}

export type ComplaintInput = {
  receivedAt: string;
  channel: ComplaintChannel;
  complainant: string;
  contact?: string | null;
  productId?: string | null;
  lotNumber?: string | null;
  category: ComplaintCategory;
  description: string;
  sampleReceived: boolean;
};

/** Cualquier persona registra la queja al recibirla. */
export async function createComplaint(ctx: ServiceContext, input: ComplaintInput) {
  if (input.productId && !(await ctx.db.product.findUnique({ where: { id: input.productId } })))
    throw new ServiceError("not_found");
  const data = {
    receivedAt: await parseDay(ctx, input.receivedAt, { notFuture: true }),
    channel: input.channel,
    complainant: requireText(input.complainant),
    contact: input.contact?.trim() || null,
    productId: input.productId || null,
    lotNumber: input.lotNumber?.trim().toUpperCase() || null,
    category: input.category,
    description: requireText(input.description, "required_fields", 10),
    sampleReceived: input.sampleReceived,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "complaint", "QJA");
      const complaint = await tx.complaint.create({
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
          action: "complaint.create",
          entityType: COMPLAINT_ENTITY,
          entityId: complaint.id,
          after: { code, ...data },
        },
        tx,
      );
      return complaint;
    }),
  );
}

async function load(ctx: ServiceContext, id: string, states: ComplaintStatus[]) {
  const c = await ctx.db.complaint.findUnique({ where: { id } });
  if (!c) throw new ServiceError("not_found");
  if (!states.includes(c.status)) throw new ServiceError("invalid_state");
  return c;
}

/** Clasificación por QA y asignación de la investigación (plazo por defecto según criticidad). */
export async function triageComplaint(
  ctx: ServiceContext,
  id: string,
  input: { classification: Classification; investigatorId: string; dueDate: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const c = await load(ctx, id, ["RECEIVED"]);
  await requireActiveUser(ctx.db, input.investigatorId);
  const dueDate = await parseDay(ctx, input.dueDate, { notPast: true });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.complaint.update({
      where: { id },
      data: {
        status: "UNDER_INVESTIGATION",
        classification: input.classification,
        investigatorId: input.investigatorId,
        dueDate,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "complaint.triage",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        before: { status: c.status },
        after: {
          status: "UNDER_INVESTIGATION",
          classification: input.classification,
          investigatorId: input.investigatorId,
          dueDate,
        },
      },
      tx,
    );
    return updated;
  });
}

/** QA anula una queja registrada por error o duplicada (no se borra). */
export async function cancelComplaint(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, "QA_APPROVE");
  const c = await load(ctx, id, ["RECEIVED"]);
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.complaint.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "complaint.cancel",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        before: { status: c.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}

export type ComplaintInvestigationInput = {
  investigation: string;
  rootCause?: string | null;
  justified: boolean | null;
  response?: string | null;
};

/** El investigador guarda su avance (borrador; puede repetirse). */
export async function saveComplaintInvestigation(
  ctx: ServiceContext,
  id: string,
  input: ComplaintInvestigationInput,
) {
  const c = await load(ctx, id, ["UNDER_INVESTIGATION"]);
  if (c.investigatorId !== ctx.actor.id) throw new ServiceError("forbidden");
  const data = {
    investigation: requireText(input.investigation, "required_fields", 10),
    rootCause: input.rootCause?.trim() || null,
    justified: input.justified,
    response: input.response?.trim() || null,
  };
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.complaint.update({ where: { id }, data });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "complaint.investigation",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        before: {
          investigation: c.investigation,
          rootCause: c.rootCause,
          justified: c.justified,
          response: c.response,
        },
        after: data,
      },
      tx,
    );
    return updated;
  });
}

/** Envío a QA firmado (Elaboró): investigación, procedencia y respuesta al cliente completas. */
export async function submitComplaint(ctx: ServiceContext, id: string, password: string) {
  const c = await load(ctx, id, ["UNDER_INVESTIGATION"]);
  if (c.investigatorId !== ctx.actor.id) throw new ServiceError("forbidden");
  if (!c.investigation || c.justified === null || !c.response)
    throw new ServiceError("investigation_incomplete");
  if (c.justified && !c.rootCause) throw new ServiceError("investigation_incomplete");
  const signer = await verifySigner(ctx, password, {
    meaning: "AUTHORED",
    entityType: COMPLAINT_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const respondedAt = new Date();
    const updated = await tx.complaint.update({
      where: { id },
      data: { status: "PENDING_QA", respondedAt },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: COMPLAINT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: c.code,
          investigation: c.investigation,
          rootCause: c.rootCause,
          justified: c.justified,
          response: c.response,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "complaint.submit",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        before: { status: c.status },
        after: { status: "PENDING_QA", respondedAt },
      },
      tx,
    );
    return updated;
  });
}

/** Registro de la notificación a la autoridad sanitaria (eventos adversos, sospecha de falsificación). */
export async function reportComplaintToAuthority(ctx: ServiceContext, id: string) {
  await requirePermission(ctx, "QA_APPROVE");
  const c = await load(ctx, id, ["RECEIVED", "UNDER_INVESTIGATION", "PENDING_QA"]);
  if (c.authorityReportedAt) throw new ServiceError("invalid_state");
  return ctx.db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.complaint.update({
      where: { id },
      data: { authorityReportedAt: now },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "complaint.authority",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        after: { authorityReportedAt: now },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Decisión de QA (distinto del investigador): aprobar cierra la queja (Aprobó); devolver la regresa a
 * investigación con comentario. Una queja procedente mayor o crítica exige CAPA; eventos adversos y sospecha de
 * falsificación exigen la notificación a la autoridad.
 */
export async function closeComplaint(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const c = await load(ctx, id, ["PENDING_QA"]);
  if (c.investigatorId === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  if (approve) {
    if (AUTHORITY_CATEGORIES.includes(c.category) && !c.authorityReportedAt)
      throw new ServiceError("authority_not_notified");
    if (c.justified && c.classification !== "MINOR") {
      const capas = await ctx.db.capa.count({
        where: { source: "COMPLAINT", sourceReference: c.code, status: { not: "CANCELLED" } },
      });
      if (capas === 0) throw new ServiceError("capa_required");
    }
  }
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: COMPLAINT_ENTITY,
    entityId: id,
  });
  const status: ComplaintStatus = approve ? "CLOSED" : "UNDER_INVESTIGATION";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.complaint.update({
      where: { id },
      data: { status, closeComment: comment, closedAt: approve ? new Date() : null },
    });
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: COMPLAINT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: c.code,
          justified: c.justified,
          response: c.response,
          decision: status,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "complaint.close" : "complaint.return",
        entityType: COMPLAINT_ENTITY,
        entityId: id,
        before: { status: c.status },
        after: { status },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}

/** Quejas que requieren acción de la persona: clasificación (QA), investigación propia o cierre (QA). */
export async function countComplaintInbox(ctx: ServiceContext) {
  const qa = await hasPermission(ctx, "QA_APPROVE");
  return ctx.db.complaint.count({
    where: {
      OR: [
        { status: "UNDER_INVESTIGATION", investigatorId: ctx.actor.id },
        ...(qa
          ? [
              { status: "RECEIVED" as const },
              { status: "PENDING_QA" as const, investigatorId: { not: ctx.actor.id } },
            ]
          : []),
      ],
    },
  });
}
