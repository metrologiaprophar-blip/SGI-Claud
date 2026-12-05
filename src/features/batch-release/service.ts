import type { BatchRecordStatus, Prisma } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";
import { batchYield, checklistComplete, parseChecklist, type ChecklistItem } from "./rules";

export const BATCH_ENTITY = "BatchRecord";

/** Investigaciones OOS y desviaciones abiertas que afectan al lote: bloquean la liberación. */
export async function openIssuesForLot(db: TenantDb, lot: { id: string; lotNumber: string }) {
  const [oos, deviations] = await Promise.all([
    db.labInvestigation.findMany({
      where: { lotId: lot.id, status: { not: "CLOSED" } },
      select: { id: true, code: true, type: true, status: true },
    }),
    db.deviation.findMany({
      where: { batches: { contains: lot.lotNumber }, status: { notIn: ["CLOSED", "CANCELLED"] } },
      select: { id: true, code: true, status: true },
    }),
  ]);
  return { oos, deviations, blocking: oos.length + deviations.length };
}

export async function listBatchRecords(db: TenantDb, filter: { status?: BatchRecordStatus } = {}) {
  const rows = await db.batchRecord.findMany({
    where: { status: filter.status },
    orderBy: { manufacturedAt: "desc" },
    take: 300,
  });
  const [lots, products] = await Promise.all([
    db.lot.findMany({
      where: { id: { in: rows.map((r) => r.lotId) } },
      select: { id: true, lotNumber: true, expiryDate: true, status: true },
    }),
    db.product.findMany({
      where: { id: { in: rows.map((r) => r.productId) } },
      select: { id: true, code: true, name: true },
    }),
  ]);
  return rows.map((r) => ({
    ...r,
    lot: lots.find((l) => l.id === r.lotId)!,
    product: products.find((p) => p.id === r.productId)!,
    yield: batchYield(r.theoreticalYield, r.actualYield, r.yieldMin, r.yieldMax),
  }));
}

export async function getBatchRecord(db: TenantDb, id: string) {
  const r = await db.batchRecord.findUnique({ where: { id } });
  if (!r) return null;
  const [lot, product, users, signatures] = await Promise.all([
    db.lot.findUniqueOrThrow({ where: { id: r.lotId } }),
    db.product.findUniqueOrThrow({ where: { id: r.productId } }),
    db.user.findMany({
      where: { id: { in: [r.preparedById, r.decidedById].filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: BATCH_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...r,
    lot,
    product,
    checklist: parseChecklist(r.checklist),
    yield: batchYield(r.theoreticalYield, r.actualYield, r.yieldMin, r.yieldMax),
    issues: await openIssuesForLot(db, lot),
    preparedBy: name(r.preparedById),
    decidedBy: name(r.decidedById),
    signatures,
  };
}

export type BatchInput = {
  productId: string;
  lotNumber: string;
  manufacturedAt: string;
  expiryDate: string;
  batchSize: number;
  unit: string;
  theoreticalYield: number;
  yieldMin?: number | null;
  yieldMax?: number | null;
};

/** Alta del expediente de un lote fabricado: crea el lote en cuarentena (o usa el existente sin expediente). */
export async function createBatchRecord(ctx: ServiceContext, input: BatchInput) {
  await requirePermission(ctx, "PRODUCTION_MANAGE");
  const product = await ctx.db.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.active) throw new ServiceError("not_found");
  const lotNumber = requireText(input.lotNumber, "required_fields", 1).toUpperCase();
  const manufacturedAt = await parseDay(ctx, input.manufacturedAt, { notFuture: true });
  const expiryDate = await parseDay(ctx, input.expiryDate);
  if (expiryDate <= manufacturedAt) throw new ServiceError("invalid_date");
  if (!(input.batchSize > 0) || !(input.theoreticalYield > 0))
    throw new ServiceError("quantity_invalid");
  const yieldMin = input.yieldMin ?? 95;
  const yieldMax = input.yieldMax ?? 102;
  if (!(yieldMin < yieldMax)) throw new ServiceError("limits_invalid");
  const unit = requireText(input.unit, "required_fields", 1);
  const existing = await ctx.db.lot.findFirst({ where: { productId: product.id, lotNumber } });
  if (existing) {
    if (await ctx.db.batchRecord.findFirst({ where: { lotId: existing.id } }))
      throw new ServiceError("batch_exists");
    if (existing.status !== "QUARANTINE") throw new ServiceError("lot_blocked");
    if (existing.expiryDate.getTime() !== expiryDate.getTime())
      throw new ServiceError("lot_expiry_mismatch");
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
            manufacturingDate: manufacturedAt,
          },
        }));
      const code = await nextCode(tx, "batchRecord", "LIB");
      const data = {
        batchSize: input.batchSize,
        unit,
        manufacturedAt,
        theoreticalYield: input.theoreticalYield,
        yieldMin,
        yieldMax,
      };
      const record = await tx.batchRecord.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          productId: product.id,
          lotId: lot.id,
          checklist: parseChecklist([]) as unknown as Prisma.InputJsonValue,
          preparedById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "batch.create",
          entityType: BATCH_ENTITY,
          entityId: record.id,
          after: { code, product: product.code, lotNumber, expiryDate, ...data },
        },
        tx,
      );
      return record;
    }),
  );
}

async function load(ctx: ServiceContext, id: string, states: BatchRecordStatus[]) {
  const r = await ctx.db.batchRecord.findUnique({ where: { id } });
  if (!r) throw new ServiceError("not_found");
  if (!states.includes(r.status)) throw new ServiceError("invalid_state");
  return r;
}

/** Guarda la revisión del expediente: rendimiento real, lista de verificación y notas. */
export async function saveBatchReview(
  ctx: ServiceContext,
  id: string,
  input: { actualYield: number | null; checklist: Partial<ChecklistItem>[]; notes?: string | null },
) {
  await requirePermission(ctx, "PRODUCTION_MANAGE");
  const r = await load(ctx, id, ["IN_REVIEW"]);
  const checklist = parseChecklist(input.checklist);
  if (checklist.some((i) => i.result === "NOT_OK" && !i.comment))
    throw new ServiceError("comment_required");
  if (input.actualYield !== null && !(input.actualYield >= 0))
    throw new ServiceError("quantity_invalid");
  const data = {
    actualYield: input.actualYield,
    checklist: checklist as unknown as Prisma.InputJsonValue,
    notes: input.notes?.trim() || null,
  };
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.batchRecord.update({ where: { id }, data });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "batch.review",
        entityType: BATCH_ENTITY,
        entityId: id,
        before: { actualYield: r.actualYield, checklist: r.checklist, notes: r.notes },
        after: { actualYield: data.actualYield, checklist, notes: data.notes },
      },
      tx,
    );
    return updated;
  });
}

const contentHash = (r: {
  code: string;
  lotId: string;
  actualYield: number | null;
  checklist: unknown;
  notes: string | null;
}) =>
  sha256(
    JSON.stringify({
      code: r.code,
      lotId: r.lotId,
      actualYield: r.actualYield,
      checklist: r.checklist,
      notes: r.notes,
    }),
  );

/** Envío a QA firmado (Elaboró): lista completa sin "no conforme" y rendimiento dentro de los límites. */
export async function submitBatchRecord(ctx: ServiceContext, id: string, password: string) {
  await requirePermission(ctx, "PRODUCTION_MANAGE");
  const r = await load(ctx, id, ["IN_REVIEW"]);
  if (!checklistComplete(parseChecklist(r.checklist)))
    throw new ServiceError("checklist_incomplete");
  const y = batchYield(r.theoreticalYield, r.actualYield, r.yieldMin, r.yieldMax);
  if (y.ok === null) throw new ServiceError("required_fields");
  if (!y.ok) throw new ServiceError("yield_out_of_limits");
  const signer = await verifySigner(ctx, password, {
    meaning: "AUTHORED",
    entityType: BATCH_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.batchRecord.update({
      where: { id },
      data: {
        status: "PENDING_QA",
        submittedAt: new Date(),
        preparedById: ctx.actor.id,
        decisionComment: null,
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: BATCH_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "batch.submit",
        entityType: BATCH_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "PENDING_QA", yieldPct: y.pct },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Decisión de Garantía de Calidad (persona distinta de quien preparó el expediente):
 * - liberar (Aprobó): sin OOS ni desviaciones abiertas del lote y lote vigente → lote liberado;
 * - rechazar (Rechazó, con comentario) → lote rechazado;
 * - devolver a revisión con comentario.
 */
export async function decideBatch(
  ctx: ServiceContext,
  id: string,
  input: { decision: "release" | "reject" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const r = await load(ctx, id, ["PENDING_QA"]);
  if (r.preparedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const lot = await ctx.db.lot.findUniqueOrThrow({ where: { id: r.lotId } });
  const release = input.decision === "release";
  const comment = release
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  if (release) {
    if ((await openIssuesForLot(ctx.db, lot)).blocking > 0)
      throw new ServiceError("lot_has_open_issues");
    if (lot.status !== "QUARANTINE") throw new ServiceError("lot_blocked");
    if (lot.expiryDate <= new Date()) throw new ServiceError("lot_expired");
  }
  const meaning =
    input.decision === "reject"
      ? "REJECTED"
      : input.decision === "release"
        ? "APPROVED"
        : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: BATCH_ENTITY,
    entityId: id,
  });
  const status: BatchRecordStatus = release
    ? "RELEASED"
    : input.decision === "reject"
      ? "REJECTED"
      : "IN_REVIEW";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.batchRecord.update({
      where: { id },
      data:
        status === "IN_REVIEW"
          ? { status, decisionComment: comment }
          : { status, decidedById: ctx.actor.id, decidedAt: new Date(), decisionComment: comment },
    });
    const lotStatus =
      status === "RELEASED" ? "RELEASED" : status === "REJECTED" ? "REJECTED" : null;
    if (lotStatus && lot.status !== lotStatus && lot.status !== "RECALLED") {
      await tx.lot.update({ where: { id: lot.id }, data: { status: lotStatus } });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "lot.status",
          entityType: "Lot",
          entityId: lot.id,
          before: { status: lot.status },
          after: { status: lotStatus, batch: r.code },
          reason: comment ?? undefined,
        },
        tx,
      );
    }
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: BATCH_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: `batch.${input.decision}`,
        entityType: BATCH_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}
