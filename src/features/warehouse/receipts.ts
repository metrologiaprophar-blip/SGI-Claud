import type { ReceiptSource, ReceiptStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { openIssuesForLot } from "../batch-release/service";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";

export const RECEIPT_ENTITY = "Receipt";

export function listReceipts(db: TenantDb, filter: { status?: ReceiptStatus } = {}) {
  return db.receipt.findMany({
    where: { status: filter.status },
    include: { lot: { include: { product: { select: { code: true, name: true } } } } },
    orderBy: { receivedAt: "desc" },
    take: 200,
  });
}

export async function getReceipt(db: TenantDb, id: string) {
  const r = await db.receipt.findUnique({
    where: { id },
    include: { lot: { include: { product: true } } },
  });
  if (!r) return null;
  const [area, recordedBy, decidedBy, signatures] = await Promise.all([
    r.areaId
      ? db.storageArea.findUnique({ where: { id: r.areaId }, select: { code: true, name: true } })
      : null,
    db.user.findUnique({ where: { id: r.recordedById }, select: { fullName: true } }),
    r.decidedById
      ? db.user.findUnique({ where: { id: r.decidedById }, select: { fullName: true } })
      : null,
    db.electronicSignature.findMany({
      where: { entityType: RECEIPT_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  return { ...r, area, recordedBy, decidedBy, signatures };
}

export type ReceiptInput = {
  source: ReceiptSource;
  supplier?: string | null;
  productId: string;
  lotNumber: string;
  expiryDate: string;
  manufacturingDate?: string | null;
  quantity: number;
  unit: string;
  receivedAt: string;
  areaId?: string | null;
  arrivalTemperature?: number | null;
  coldChainOk?: boolean | null;
  packagingOk: boolean;
  documentationOk: boolean;
  observations?: string | null;
};

/**
 * Recepción: registra el ingreso y deja el lote en cuarentena hasta la decisión de QA. Si el lote ya existe,
 * debe coincidir el vencimiento; un lote rechazado o retirado no puede volver a ingresar.
 */
export async function createReceipt(ctx: ServiceContext, input: ReceiptInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const product = await ctx.db.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.active) throw new ServiceError("not_found");
  if (input.areaId && !(await ctx.db.storageArea.findUnique({ where: { id: input.areaId } })))
    throw new ServiceError("not_found");
  const lotNumber = requireText(input.lotNumber, "required_fields", 1).toUpperCase();
  const unit = requireText(input.unit, "required_fields", 1);
  if (!(input.quantity > 0)) throw new ServiceError("quantity_invalid");
  if (input.source === "SUPPLIER" && !input.supplier?.trim())
    throw new ServiceError("required_fields");
  const receivedAt = await parseDay(ctx, input.receivedAt, { notFuture: true });
  const expiryDate = await parseDay(ctx, input.expiryDate);
  const manufacturingDate = input.manufacturingDate
    ? await parseDay(ctx, input.manufacturingDate)
    : null;
  if (expiryDate <= receivedAt) throw new ServiceError("lot_expired");
  if (manufacturingDate && manufacturingDate >= expiryDate) throw new ServiceError("invalid_date");
  const arrivalTemperature =
    input.arrivalTemperature === null ||
    input.arrivalTemperature === undefined ||
    Number.isNaN(input.arrivalTemperature)
      ? null
      : input.arrivalTemperature;
  if (product.requiresColdChain && (arrivalTemperature === null || input.coldChainOk == null))
    throw new ServiceError("cold_chain_data_required");

  const existing = await ctx.db.lot.findFirst({ where: { productId: product.id, lotNumber } });
  if (existing) {
    if (existing.expiryDate.getTime() !== expiryDate.getTime())
      throw new ServiceError("lot_expiry_mismatch");
    if (existing.status === "REJECTED" || existing.status === "RECALLED")
      throw new ServiceError("lot_blocked");
  }

  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const lot =
        existing ??
        (await tx.lot.create({
          data: {
            organizationId: ctx.actor.organizationId,
            productId: product.id,
            lotNumber,
            expiryDate,
            manufacturingDate,
            status: "QUARANTINE",
          },
        }));
      if (!existing) {
        await logAudit(
          {
            ...auditBase(ctx),
            action: "lot.create",
            entityType: "Lot",
            entityId: lot.id,
            after: { product: product.code, lotNumber, expiryDate, status: "QUARANTINE" },
          },
          tx,
        );
      }
      const code = await nextCode(tx, "receipt", "REC");
      const data = {
        source: input.source,
        supplier: input.supplier?.trim() || null,
        quantity: input.quantity,
        unit,
        receivedAt,
        areaId: input.areaId || null,
        arrivalTemperature,
        coldChainOk: product.requiresColdChain ? !!input.coldChainOk : (input.coldChainOk ?? null),
        packagingOk: input.packagingOk,
        documentationOk: input.documentationOk,
        observations: input.observations?.trim() || null,
      };
      const receipt = await tx.receipt.create({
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
          action: "receipt.create",
          entityType: RECEIPT_ENTITY,
          entityId: receipt.id,
          after: { code, product: product.code, lotNumber, ...data },
        },
        tx,
      );
      return receipt;
    }),
  );
}

export type ReceiptDecisionInput = {
  decision: "release" | "reject";
  comment?: string | null;
  password: string;
};

/**
 * Decisión de Garantía de Calidad sobre la recepción (firma APPROVED o REJECTED). Quien registró la
 * recepción no la decide. Liberar exige embalaje, documentación y cadena de frío conformes.
 */
export async function decideReceipt(ctx: ServiceContext, id: string, input: ReceiptDecisionInput) {
  await requirePermission(ctx, "QA_APPROVE");
  const receipt = await ctx.db.receipt.findUnique({ where: { id }, include: { lot: true } });
  if (!receipt) throw new ServiceError("not_found");
  if (receipt.status !== "QUARANTINE") throw new ServiceError("invalid_state");
  if (receipt.recordedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const release = input.decision === "release";
  const comment = release
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  if (release) {
    if (!receipt.packagingOk || !receipt.documentationOk || receipt.coldChainOk === false)
      throw new ServiceError("receipt_conditions_not_met");
    if (receipt.lot.status === "REJECTED" || receipt.lot.status === "RECALLED")
      throw new ServiceError("lot_blocked");
    if (receipt.lot.expiryDate <= new Date()) throw new ServiceError("lot_expired");
    // Lote fabricado: lo libera QA en su expediente de lote; un OOS o desviación abierta lo bloquea.
    const batch = await ctx.db.batchRecord.findFirst({ where: { lotId: receipt.lotId } });
    if (batch && batch.status !== "RELEASED") throw new ServiceError("batch_not_released");
    if ((await openIssuesForLot(ctx.db, receipt.lot)).blocking > 0)
      throw new ServiceError("lot_has_open_issues");
  }
  const meaning = release ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: RECEIPT_ENTITY,
    entityId: id,
  });
  const status = release ? "RELEASED" : "REJECTED";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.receipt.update({
      where: { id },
      data: { status, decidedById: ctx.actor.id, decidedAt: new Date(), decisionComment: comment },
    });
    let lotStatus: "RELEASED" | "REJECTED" | null = null;
    if (release && receipt.lot.status === "QUARANTINE") lotStatus = "RELEASED";
    if (!release && receipt.lot.status === "QUARANTINE") {
      const released = await tx.receipt.count({
        where: { lotId: receipt.lotId, status: "RELEASED" },
      });
      if (released === 0) lotStatus = "REJECTED";
    }
    if (lotStatus) {
      await tx.lot.update({ where: { id: receipt.lotId }, data: { status: lotStatus } });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "lot.status",
          entityType: "Lot",
          entityId: receipt.lotId,
          before: { status: receipt.lot.status },
          after: { status: lotStatus, receipt: receipt.code },
        },
        tx,
      );
    }
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: RECEIPT_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: receipt.code,
          lotId: receipt.lotId,
          quantity: receipt.quantity,
          packagingOk: receipt.packagingOk,
          documentationOk: receipt.documentationOk,
          coldChainOk: receipt.coldChainOk,
          decision: status,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: release ? "receipt.release" : "receipt.reject",
        entityType: RECEIPT_ENTITY,
        entityId: id,
        before: { status: receipt.status },
        after: { status },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}
