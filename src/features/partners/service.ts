import { Prisma, type PartnerStatus, type PartnerType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { addMonths } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";
import { EVALUATION_CRITERIA, evaluationResult, weightedScore, type CriterionScore } from "./rules";

export const PARTNER_ENTITY = "Partner";
const PREFIX: Record<PartnerType, string> = {
  SUPPLIER: "PRV",
  SERVICE: "SRV",
  CARRIER: "TRP",
  CUSTOMER: "CLI",
};

export function listPartners(
  db: TenantDb,
  filter: { type?: PartnerType; status?: PartnerStatus; q?: string } = {},
) {
  const q = filter.q?.trim();
  return db.partner.findMany({
    where: {
      type: filter.type,
      status: filter.status,
      ...(q
        ? { OR: [{ code: { contains: q } }, { name: { contains: q } }, { taxId: { contains: q } }] }
        : {}),
    },
    orderBy: [{ type: "asc" }, { code: "asc" }],
    take: 500,
  });
}

export async function getPartner(db: TenantDb, id: string) {
  const partner = await db.partner.findUnique({
    where: { id },
    include: { evaluations: { orderBy: { evaluatedAt: "desc" } } },
  });
  if (!partner) return null;
  const [audits, signatures, evaluators] = await Promise.all([
    db.audit.findMany({
      where: { partnerId: id },
      select: { id: true, code: true, title: true, status: true, plannedDate: true, score: true },
      orderBy: { plannedDate: "desc" },
    }),
    db.electronicSignature.findMany({
      where: { entityType: PARTNER_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
    db.user.findMany({
      where: { id: { in: partner.evaluations.map((e) => e.evaluatedById) } },
      select: { id: true, fullName: true },
    }),
  ]);
  const evaluations = partner.evaluations.map((e) => ({
    ...e,
    criteria: parseCriteria(e.criteria),
    evaluatedBy: evaluators.find((u) => u.id === e.evaluatedById)?.fullName ?? null,
  }));
  return { ...partner, evaluations, audits, signatures };
}

export function parseCriteria(value: unknown): CriterionScore[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((c) => c as Partial<CriterionScore>)
    .filter((c): c is CriterionScore =>
      EVALUATION_CRITERIA.includes(c.key as CriterionScore["key"]),
    )
    .map((c) => ({ key: c.key, weight: Number(c.weight), score: Number(c.score) }));
}

export type PartnerInput = {
  type: PartnerType;
  name: string;
  category?: string | null;
  taxId?: string | null;
  country?: string | null;
  contact?: string | null;
  email?: string | null;
  phone?: string | null;
  critical: boolean;
  licenseNumber?: string | null;
  licenseExpiry?: string | null;
};

async function normalizePartner(ctx: ServiceContext, input: Omit<PartnerInput, "type">) {
  const email = input.email?.trim() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ServiceError("invalid_email");
  return {
    name: requireText(input.name),
    category: input.category?.trim() || null,
    taxId: input.taxId?.trim() || null,
    country: input.country?.trim() || null,
    contact: input.contact?.trim() || null,
    email,
    phone: input.phone?.trim() || null,
    critical: input.critical,
    licenseNumber: input.licenseNumber?.trim() || null,
    licenseExpiry: input.licenseExpiry ? await parseDay(ctx, input.licenseExpiry) : null,
  };
}

/** Alta de proveedor, prestador, transportista o cliente: queda "pendiente" hasta su calificación por QA. */
export async function createPartner(ctx: ServiceContext, input: PartnerInput) {
  await requirePermission(ctx, "SUPPLIER_MANAGE");
  const data = await normalizePartner(ctx, input);
  if (
    data.taxId &&
    (await ctx.db.partner.findFirst({ where: { taxId: data.taxId, type: input.type } }))
  )
    throw new ServiceError("partner_duplicate");
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "partner", PREFIX[input.type]);
      const partner = await tx.partner.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          type: input.type,
          createdById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "partner.create",
          entityType: PARTNER_ENTITY,
          entityId: partner.id,
          after: { code, type: input.type, ...data },
        },
        tx,
      );
      return partner;
    }),
  );
}

export async function updatePartner(
  ctx: ServiceContext,
  id: string,
  input: Omit<PartnerInput, "type">,
  reason: string,
) {
  await requirePermission(ctx, "SUPPLIER_MANAGE");
  const current = await ctx.db.partner.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = await normalizePartner(ctx, input);
  const changes = diff(current, next);
  if (!changes.changed) return current;
  try {
    return await ctx.db.$transaction(async (tx) => {
      const updated = await tx.partner.update({ where: { id }, data: next });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "partner.update",
          entityType: PARTNER_ENTITY,
          entityId: id,
          before: changes.before,
          after: changes.after,
          reason: text,
        },
        tx,
      );
      return updated;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("partner_duplicate");
    throw e;
  }
}

/**
 * Evaluación con criterios ponderados, firmada por QA (Aprobó). El resultado (aprobado ≥ 80, condicionado
 * ≥ 60, descalificado < 60) pasa a ser el estado del socio y fija la próxima evaluación a 12 meses.
 */
export async function evaluatePartner(
  ctx: ServiceContext,
  id: string,
  input: {
    evaluatedAt: string;
    criteria: CriterionScore[];
    comments?: string | null;
    password: string;
  },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const partner = await ctx.db.partner.findUnique({ where: { id } });
  if (!partner) throw new ServiceError("not_found");
  const criteria = parseCriteria(input.criteria);
  if (
    criteria.length !== input.criteria.length ||
    new Set(criteria.map((c) => c.key)).size !== criteria.length
  )
    throw new ServiceError("validation");
  const totalScore = weightedScore(criteria);
  if (totalScore === null) throw new ServiceError("evaluation_invalid");
  const evaluatedAt = await parseDay(ctx, input.evaluatedAt, { notFuture: true });
  const result = evaluationResult(totalScore);
  const comments = input.comments?.trim() || null;
  if (result !== "APPROVED" && !comments) throw new ServiceError("comment_required");
  const signer = await verifySigner(ctx, input.password, {
    meaning: "APPROVED",
    entityType: PARTNER_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const evaluation = await tx.partnerEvaluation.create({
      data: {
        organizationId: ctx.actor.organizationId,
        partnerId: id,
        evaluatedAt,
        criteria,
        totalScore,
        result,
        comments,
        evaluatedById: ctx.actor.id,
      },
    });
    const nextEvaluationDue = addMonths(evaluatedAt, 12);
    await tx.partner.update({
      where: { id },
      data: {
        status: result,
        statusReason: comments,
        lastScore: totalScore,
        lastEvaluatedAt: evaluatedAt,
        nextEvaluationDue,
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: PARTNER_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({ code: partner.code, evaluatedAt, criteria, totalScore, result }),
      ),
      comment: comments,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "partner.evaluate",
        entityType: PARTNER_ENTITY,
        entityId: id,
        before: { status: partner.status, lastScore: partner.lastScore },
        after: { status: result, totalScore, nextEvaluationDue },
        reason: comments ?? undefined,
      },
      tx,
    );
    return evaluation;
  });
}

/** Suspensión (firmada por QA, con motivo): el socio deja de estar calificado hasta una nueva evaluación. */
export async function suspendPartner(
  ctx: ServiceContext,
  id: string,
  input: { reason: string; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const partner = await ctx.db.partner.findUnique({ where: { id } });
  if (!partner) throw new ServiceError("not_found");
  if (partner.status === "SUSPENDED") throw new ServiceError("invalid_state");
  const reason = requireText(input.reason, "reason_required", 3);
  const signer = await verifySigner(ctx, input.password, {
    meaning: "REJECTED",
    entityType: PARTNER_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.partner.update({
      where: { id },
      data: { status: "SUSPENDED", statusReason: reason },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "REJECTED",
      entityType: PARTNER_ENTITY,
      entityId: id,
      contentHash: sha256(JSON.stringify({ code: partner.code, status: "SUSPENDED", reason })),
      comment: reason,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "partner.suspend",
        entityType: PARTNER_ENTITY,
        entityId: id,
        before: { status: partner.status },
        after: { status: "SUSPENDED" },
        reason,
      },
      tx,
    );
    return updated;
  });
}

/** Vencimientos: evaluaciones y licencias/permisos que vencen en `days` días (o ya vencidos). */
export async function partnerAlerts(db: TenantDb, days = 30) {
  const until = new Date(Date.now() + days * 86_400_000);
  const [evaluationsDue, licensesDue, pending] = await Promise.all([
    db.partner.findMany({
      where: {
        nextEvaluationDue: { lte: until },
        status: { notIn: ["SUSPENDED", "DISQUALIFIED"] },
      },
      orderBy: { nextEvaluationDue: "asc" },
    }),
    db.partner.findMany({
      where: { licenseExpiry: { lte: until }, status: { notIn: ["SUSPENDED", "DISQUALIFIED"] } },
      orderBy: { licenseExpiry: "asc" },
    }),
    db.partner.findMany({ where: { status: "PENDING" }, orderBy: { code: "asc" } }),
  ]);
  return { evaluationsDue, licensesDue, pending };
}
