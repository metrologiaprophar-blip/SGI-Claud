import type { ReturnStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";

export const RETURN_ENTITY = "ProductReturn";

export function listReturns(db: TenantDb, filter: { status?: ReturnStatus } = {}) {
  return db.productReturn.findMany({
    where: { status: filter.status },
    include: { lot: { include: { product: { select: { code: true, name: true } } } } },
    orderBy: { receivedAt: "desc" },
    take: 200,
  });
}

export async function getReturn(db: TenantDb, id: string) {
  const r = await db.productReturn.findUnique({
    where: { id },
    include: { lot: { include: { product: true } } },
  });
  if (!r) return null;
  const [recordedBy, decidedBy, signatures] = await Promise.all([
    db.user.findUnique({ where: { id: r.recordedById }, select: { fullName: true } }),
    r.decidedById
      ? db.user.findUnique({ where: { id: r.decidedById }, select: { fullName: true } })
      : null,
    db.electronicSignature.findMany({
      where: { entityType: RETURN_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  return { ...r, recordedBy, decidedBy, signatures };
}

export type ReturnInput = {
  customer: string;
  lotId: string;
  quantity: number;
  unit: string;
  reason: string;
  receivedAt: string;
  conditionOk: boolean;
  temperatureOk?: boolean | null;
};

/** Devolución de cliente: ingresa en cuarentena (zona de devoluciones) hasta la decisión de QA. */
export async function createReturn(ctx: ServiceContext, input: ReturnInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const lot = await ctx.db.lot.findUnique({
    where: { id: input.lotId },
    include: { product: true },
  });
  if (!lot) throw new ServiceError("not_found");
  if (!(input.quantity > 0)) throw new ServiceError("quantity_invalid");
  if (lot.product.requiresColdChain && input.temperatureOk == null)
    throw new ServiceError("cold_chain_data_required");
  const data = {
    customer: requireText(input.customer),
    quantity: input.quantity,
    unit: requireText(input.unit, "required_fields", 1),
    reason: requireText(input.reason),
    receivedAt: await parseDay(ctx, input.receivedAt, { notFuture: true }),
    conditionOk: input.conditionOk,
    temperatureOk: input.temperatureOk ?? null,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "productReturn", "DVL");
      const r = await tx.productReturn.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          lotId: lot.id,
          recordedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "return.create",
          entityType: RETURN_ENTITY,
          entityId: r.id,
          after: { code, lot: lot.lotNumber, product: lot.product.code, ...data },
        },
        tx,
      );
      return r;
    }),
  );
}

export type ReturnDecision = "RESTOCKED" | "DESTROYED" | "INVESTIGATION";

/**
 * Decisión de QA (firma APPROVED). Reintegrar al inventario vendible exige producto íntegro, temperatura
 * conforme durante la devolución y lote liberado y vigente. Quien registró la devolución no la decide.
 */
export async function decideReturn(
  ctx: ServiceContext,
  id: string,
  input: { decision: ReturnDecision; comment: string; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const r = await ctx.db.productReturn.findUnique({ where: { id }, include: { lot: true } });
  if (!r) throw new ServiceError("not_found");
  if (r.status !== "QUARANTINE" && r.status !== "INVESTIGATION")
    throw new ServiceError("invalid_state");
  if (r.status === "INVESTIGATION" && input.decision === "INVESTIGATION")
    throw new ServiceError("invalid_state");
  if (r.recordedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const comment = requireText(input.comment, "comment_required", 3);
  if (input.decision === "RESTOCKED") {
    if (!r.conditionOk || r.temperatureOk === false)
      throw new ServiceError("return_conditions_not_met");
    if (r.lot.status !== "RELEASED" || r.lot.expiryDate <= new Date())
      throw new ServiceError("lot_not_released");
  }
  const signer = await verifySigner(ctx, input.password, {
    meaning: "APPROVED",
    entityType: RETURN_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReturn.update({
      where: { id },
      data: {
        status: input.decision,
        decisionComment: comment,
        decidedById: ctx.actor.id,
        decidedAt: new Date(),
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: RETURN_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: r.code,
          lotId: r.lotId,
          quantity: r.quantity,
          conditionOk: r.conditionOk,
          temperatureOk: r.temperatureOk,
          decision: input.decision,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "return.decide",
        entityType: RETURN_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: input.decision },
        reason: comment,
      },
      tx,
    );
    return updated;
  });
}
