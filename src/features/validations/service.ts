import type { ValidationStatus, ValidationType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { addMonths } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";

export const VALIDATION_ENTITY = "Validation";

export function listValidations(
  db: TenantDb,
  filter: { type?: ValidationType; status?: ValidationStatus } = {},
) {
  return db.validation.findMany({
    where: { type: filter.type, status: filter.status },
    orderBy: { code: "desc" },
    take: 300,
  });
}

/** Validaciones vigentes cuya revalidación vence en `days` días (o ya venció). */
export function revalidationsDue(db: TenantDb, days = 60) {
  return db.validation.findMany({
    where: {
      status: "VALIDATED",
      revalidationDue: { lte: new Date(Date.now() + days * 86_400_000) },
    },
    orderBy: { revalidationDue: "asc" },
  });
}

export async function getValidation(db: TenantDb, id: string) {
  const v = await db.validation.findUnique({ where: { id } });
  if (!v) return null;
  const ids = [v.preparedById, v.protocolApprovedById, v.executedById, v.reportApprovedById].filter(
    (x): x is string => !!x,
  );
  const [users, process, product, signatures] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    db.process.findUnique({ where: { id: v.processId }, select: { code: true, name: true } }),
    v.productId
      ? db.product.findUnique({
          where: { id: v.productId },
          select: { id: true, code: true, name: true },
        })
      : null,
    db.electronicSignature.findMany({
      where: { entityType: VALIDATION_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...v,
    process,
    product,
    signatures,
    preparedBy: name(v.preparedById),
    protocolApprovedBy: name(v.protocolApprovedById),
    executedBy: name(v.executedById),
    reportApprovedBy: name(v.reportApprovedById),
  };
}

export type ValidationInput = {
  type: ValidationType;
  title: string;
  scope: string;
  productId?: string | null;
  processId: string;
  systemOrEquipment?: string | null;
  gampCategory?: number | null;
  protocolRef: string;
  acceptanceCriteria: string;
  revalidationMonths?: number | null;
};

/** Alta en borrador (protocolo por aprobar). Un sistema computarizado exige la categoría GAMP 5 (1, 3, 4 o 5). */
export async function createValidation(ctx: ServiceContext, input: ValidationInput) {
  await requirePermission(ctx, "VALIDATION_MANAGE");
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  if (input.productId && !(await ctx.db.product.findUnique({ where: { id: input.productId } })))
    throw new ServiceError("not_found");
  const gamp = input.gampCategory ?? null;
  if (input.type === "COMPUTERIZED_SYSTEM" && (gamp === null || ![1, 3, 4, 5].includes(gamp)))
    throw new ServiceError("gamp_category_required");
  const months = input.revalidationMonths ?? null;
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 120))
    throw new ServiceError("validation");
  const data = {
    type: input.type,
    title: requireText(input.title),
    scope: requireText(input.scope, "required_fields", 5),
    productId: input.productId || null,
    processId: input.processId,
    systemOrEquipment: input.systemOrEquipment?.trim() || null,
    gampCategory: input.type === "COMPUTERIZED_SYSTEM" ? gamp : null,
    protocolRef: requireText(input.protocolRef, "required_fields", 2),
    acceptanceCriteria: requireText(input.acceptanceCriteria, "required_fields", 5),
    revalidationMonths: months,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "validation", "VAL");
      const v = await tx.validation.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          preparedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "validation.create",
          entityType: VALIDATION_ENTITY,
          entityId: v.id,
          after: { code, ...data },
        },
        tx,
      );
      return v;
    }),
  );
}

async function load(ctx: ServiceContext, id: string, states: ValidationStatus[]) {
  const v = await ctx.db.validation.findUnique({ where: { id } });
  if (!v) throw new ServiceError("not_found");
  if (!states.includes(v.status)) throw new ServiceError("invalid_state");
  return v;
}

/** QA aprueba el protocolo (Aprobó), distinto de quien lo preparó. */
export async function approveProtocol(ctx: ServiceContext, id: string, password: string) {
  await requirePermission(ctx, "QA_APPROVE");
  const v = await load(ctx, id, ["DRAFT"]);
  if (v.preparedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const signer = await verifySigner(ctx, password, {
    meaning: "APPROVED",
    entityType: VALIDATION_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.validation.update({
      where: { id },
      data: {
        status: "PROTOCOL_APPROVED",
        protocolApprovedById: ctx.actor.id,
        protocolApprovedAt: new Date(),
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: VALIDATION_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: v.code,
          protocolRef: v.protocolRef,
          acceptanceCriteria: v.acceptanceCriteria,
          scope: v.scope,
        }),
      ),
      comment: "protocol",
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "validation.protocol",
        entityType: VALIDATION_ENTITY,
        entityId: id,
        before: { status: v.status },
        after: { status: "PROTOCOL_APPROVED" },
      },
      tx,
    );
    return updated;
  });
}

/** Registro de la ejecución y del informe (Elaboró): resultados, desviaciones, conclusión y si cumple. */
export async function recordExecution(
  ctx: ServiceContext,
  id: string,
  input: {
    executedAt: string;
    results: string;
    deviationsSummary?: string | null;
    conclusion: string;
    passed: boolean;
    password: string;
  },
) {
  await requirePermission(ctx, "VALIDATION_MANAGE");
  const v = await load(ctx, id, ["PROTOCOL_APPROVED"]);
  const executedAt = await parseDay(ctx, input.executedAt, { notFuture: true });
  if (v.protocolApprovedAt && executedAt.getTime() + 86_400_000 < v.protocolApprovedAt.getTime())
    throw new ServiceError("executed_before_protocol");
  const data = {
    executedAt,
    results: requireText(input.results, "required_fields", 10),
    deviationsSummary: input.deviationsSummary?.trim() || null,
    conclusion: requireText(input.conclusion, "required_fields", 10),
    passed: input.passed,
  };
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: VALIDATION_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.validation.update({
      where: { id },
      data: { ...data, status: "EXECUTED", executedById: ctx.actor.id },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: VALIDATION_ENTITY,
      entityId: id,
      contentHash: sha256(JSON.stringify({ code: v.code, ...data })),
      comment: "report",
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "validation.execute",
        entityType: VALIDATION_ENTITY,
        entityId: id,
        before: { status: v.status },
        after: { status: "EXECUTED", passed: data.passed },
      },
      tx,
    );
    return updated;
  });
}

/**
 * QA aprueba el informe (Aprobó) o lo devuelve. Aprobado: validado (con revalidación según el intervalo) o
 * fallido si no cumplió los criterios. Quien ejecutó no aprueba su informe.
 */
export async function decideReport(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const v = await load(ctx, id, ["EXECUTED"]);
  if (v.executedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: VALIDATION_ENTITY,
    entityId: id,
  });
  const now = new Date();
  const status: ValidationStatus = !approve
    ? "PROTOCOL_APPROVED"
    : v.passed
      ? "VALIDATED"
      : "FAILED";
  const revalidationDue =
    status === "VALIDATED" && v.revalidationMonths ? addMonths(now, v.revalidationMonths) : null;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.validation.update({
      where: { id },
      data: approve
        ? { status, reportApprovedById: ctx.actor.id, reportApprovedAt: now, revalidationDue }
        : { status },
    });
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: VALIDATION_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: v.code,
          results: v.results,
          conclusion: v.conclusion,
          passed: v.passed,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "validation.approve" : "validation.return",
        entityType: VALIDATION_ENTITY,
        entityId: id,
        before: { status: v.status },
        after: { status, revalidationDue },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}

export async function cancelValidation(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, "VALIDATION_MANAGE");
  const v = await load(ctx, id, ["DRAFT", "PROTOCOL_APPROVED"]);
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.validation.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "validation.cancel",
        entityType: VALIDATION_ENTITY,
        entityId: id,
        before: { status: v.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}
