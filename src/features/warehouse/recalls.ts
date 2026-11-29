import type { RecallClass, RecallStatus, RecallType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, requireActiveUser, requireText, withCodeRetry } from "../quality/shared";
import { recallRecovery } from "./rules";

export const RECALL_ENTITY = "Recall";

export async function listRecalls(db: TenantDb, filter: { status?: RecallStatus } = {}) {
  const recalls = await db.recall.findMany({
    where: { status: filter.status },
    include: { lot: { include: { product: { select: { code: true, name: true } } } }, lines: true },
    orderBy: { startedAt: "desc" },
    take: 200,
  });
  return recalls.map((r) => ({ ...r, recovery: recallRecovery(r.lines) }));
}

export async function getRecall(db: TenantDb, id: string) {
  const r = await db.recall.findUnique({
    where: { id },
    include: {
      lot: { include: { product: true } },
      lines: {
        include: { shipmentLine: { include: { shipment: true } } },
        orderBy: { customer: "asc" },
      },
    },
  });
  if (!r) return null;
  const [coordinator, signatures] = await Promise.all([
    db.user.findUnique({ where: { id: r.coordinatorId }, select: { fullName: true } }),
    db.electronicSignature.findMany({
      where: { entityType: RECALL_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const scopeMinutes = r.scopeIdentifiedAt
    ? Math.round((r.scopeIdentifiedAt.getTime() - r.startedAt.getTime()) / 60_000)
    : null;
  return { ...r, coordinator, signatures, recovery: recallRecovery(r.lines), scopeMinutes };
}

export type RecallInput = {
  type: RecallType;
  lotId: string;
  reason: string;
  classification: RecallClass;
  coordinatorId: string;
};

/**
 * Inicia un retiro (real o simulacro) y calcula su alcance a partir de la trazabilidad de despachos del
 * lote: una línea por cliente/despacho. Un retiro real bloquea el lote (RECALLED).
 */
export async function createRecall(ctx: ServiceContext, input: RecallInput) {
  await requirePermission(ctx, "QA_APPROVE");
  const lot = await ctx.db.lot.findUnique({
    where: { id: input.lotId },
    include: { product: true },
  });
  if (!lot) throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.coordinatorId);
  const reason = requireText(input.reason, "required_fields", 10);
  if (
    input.type === "REAL" &&
    (await ctx.db.recall.count({ where: { lotId: lot.id, type: "REAL", status: "OPEN" } })) > 0
  )
    throw new ServiceError("recall_already_open");
  const shipped = await ctx.db.shipmentLine.findMany({
    where: { lotId: lot.id },
    include: { shipment: { select: { customer: true, code: true } } },
  });
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const startedAt = new Date();
      const code = await nextCode(tx, "recall", input.type === "MOCK" ? "SIM" : "RM");
      const recall = await tx.recall.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          type: input.type,
          lotId: lot.id,
          reason,
          classification: input.classification,
          startedAt,
          coordinatorId: input.coordinatorId,
          scopeIdentifiedAt: new Date(),
        },
      });
      for (const line of shipped) {
        await tx.recallLine.create({
          data: {
            organizationId: ctx.actor.organizationId,
            recallId: recall.id,
            shipmentLineId: line.id,
            customer: line.shipment.customer,
            quantityShipped: line.quantity,
          },
        });
      }
      if (input.type === "REAL" && lot.status !== "RECALLED") {
        await tx.lot.update({ where: { id: lot.id }, data: { status: "RECALLED" } });
        await logAudit(
          {
            ...auditBase(ctx),
            action: "lot.status",
            entityType: "Lot",
            entityId: lot.id,
            before: { status: lot.status },
            after: { status: "RECALLED", recall: code },
            reason,
          },
          tx,
        );
      }
      await logAudit(
        {
          ...auditBase(ctx),
          action: "recall.create",
          entityType: RECALL_ENTITY,
          entityId: recall.id,
          after: {
            code,
            type: input.type,
            classification: input.classification,
            lot: lot.lotNumber,
            product: lot.product.code,
            customers: shipped.length,
          },
          reason,
        },
        tx,
      );
      return recall;
    }),
  );
}

async function openRecall(ctx: ServiceContext, id: string) {
  await requirePermission(ctx, "QA_APPROVE");
  const r = await ctx.db.recall.findUnique({ where: { id } });
  if (!r) throw new ServiceError("not_found");
  if (r.status !== "OPEN") throw new ServiceError("invalid_state");
  return r;
}

/** Registra la notificación al cliente y la cantidad recuperada (no más de lo despachado). */
export async function updateRecallLine(
  ctx: ServiceContext,
  lineId: string,
  input: { notified: boolean; quantityRecovered: number },
) {
  const line = await ctx.db.recallLine.findUnique({ where: { id: lineId } });
  if (!line) throw new ServiceError("not_found");
  await openRecall(ctx, line.recallId);
  if (!(input.quantityRecovered >= 0) || input.quantityRecovered > line.quantityShipped)
    throw new ServiceError("quantity_invalid");
  const notifiedAt = input.notified ? (line.notifiedAt ?? new Date()) : null;
  if (!notifiedAt && input.quantityRecovered > 0) throw new ServiceError("customer_not_notified");
  if (line.notifiedAt && !input.notified) throw new ServiceError("invalid_state");
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.recallLine.update({
      where: { id: lineId },
      data: { notifiedAt, quantityRecovered: input.quantityRecovered },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "recall.line",
        entityType: RECALL_ENTITY,
        entityId: line.recallId,
        before: {
          customer: line.customer,
          notifiedAt: line.notifiedAt,
          quantityRecovered: line.quantityRecovered,
        },
        after: { customer: line.customer, notifiedAt, quantityRecovered: input.quantityRecovered },
      },
      tx,
    );
    return updated;
  });
}

/** Notificación a la autoridad sanitaria (ARCSA). Solo retiros reales. */
export async function notifyAuthority(ctx: ServiceContext, id: string) {
  const r = await openRecall(ctx, id);
  if (r.type !== "REAL" || r.authorityNotifiedAt) throw new ServiceError("invalid_state");
  return ctx.db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.recall.update({ where: { id }, data: { authorityNotifiedAt: now } });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "recall.authority",
        entityType: RECALL_ENTITY,
        entityId: id,
        after: { authorityNotifiedAt: now },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Cierre con conclusión y firma VERIFIED. Todos los clientes deben estar notificados; un retiro real de
 * clase I o II exige la notificación a la autoridad.
 */
export async function closeRecall(
  ctx: ServiceContext,
  id: string,
  input: { conclusion: string; password: string },
) {
  const r = await openRecall(ctx, id);
  const lines = await ctx.db.recallLine.findMany({ where: { recallId: id } });
  if (lines.some((l) => !l.notifiedAt)) throw new ServiceError("customer_not_notified");
  if (r.type === "REAL" && r.classification !== "CLASS_III" && !r.authorityNotifiedAt)
    throw new ServiceError("authority_not_notified");
  const conclusion = requireText(input.conclusion, "required_fields", 10);
  const recovery = recallRecovery(lines);
  const signer = await verifySigner(ctx, input.password, {
    meaning: "VERIFIED",
    entityType: RECALL_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const closedAt = new Date();
    const updated = await tx.recall.update({
      where: { id },
      data: { status: "CLOSED", closedAt, conclusion },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "VERIFIED",
      entityType: RECALL_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: r.code,
          lines: lines.map((l) => [
            l.customer,
            l.quantityShipped,
            l.quantityRecovered,
            l.notifiedAt,
          ]),
          conclusion,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "recall.close",
        entityType: RECALL_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "CLOSED", ...recovery, conclusion },
      },
      tx,
    );
    return updated;
  });
}
