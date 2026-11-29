import type { ShipmentStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";
import { fefoEarlierLot } from "./rules";

export const SHIPMENT_ENTITY = "Shipment";

export function listShipments(db: TenantDb, filter: { status?: ShipmentStatus; q?: string } = {}) {
  const q = filter.q?.trim();
  return db.shipment.findMany({
    where: {
      status: filter.status,
      ...(q ? { OR: [{ code: { contains: q } }, { customer: { contains: q } }] } : {}),
    },
    include: {
      lines: { include: { lot: { include: { product: { select: { code: true, name: true } } } } } },
    },
    orderBy: { shippedAt: "desc" },
    take: 200,
  });
}

export async function getShipment(db: TenantDb, id: string) {
  const s = await db.shipment.findUnique({
    where: { id },
    include: { lines: { include: { lot: { include: { product: true } } } } },
  });
  if (!s) return null;
  const recordedBy = await db.user.findUnique({
    where: { id: s.recordedById },
    select: { fullName: true },
  });
  return { ...s, recordedBy };
}

export type ShipmentLineInput = { lotId: string; quantity: number; unit: string };
export type ShipmentInput = {
  customer: string;
  destination: string;
  carrier: string;
  shippedAt: string;
  fefoJustification?: string | null;
  lines: ShipmentLineInput[];
};

/**
 * Despacho: solo lotes liberados y vigentes. Aplica FEFO: si hay un lote liberado del mismo producto que
 * vence antes y no se despacha, se exige una justificación. Con un producto de cadena de frío, el despacho
 * queda marcado como tal (control de temperatura a la entrega).
 */
export async function createShipment(ctx: ServiceContext, input: ShipmentInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const customer = requireText(input.customer);
  const destination = requireText(input.destination);
  const carrier = requireText(input.carrier, "required_fields", 2);
  const shippedAt = await parseDay(ctx, input.shippedAt, { notFuture: true });
  if (input.lines.length === 0) throw new ServiceError("lines_required");
  const ids = input.lines.map((l) => l.lotId);
  if (new Set(ids).size !== ids.length) throw new ServiceError("duplicate_lot");
  const lots = await ctx.db.lot.findMany({
    where: { id: { in: ids } },
    include: { product: true },
  });
  if (lots.length !== ids.length) throw new ServiceError("not_found");
  const now = new Date();
  for (const lot of lots) {
    if (lot.status !== "RELEASED") throw new ServiceError("lot_not_released");
    if (lot.expiryDate <= now) throw new ServiceError("lot_expired");
  }
  for (const l of input.lines) {
    if (!(l.quantity > 0)) throw new ServiceError("quantity_invalid");
    requireText(l.unit, "required_fields", 1);
  }
  const released = await ctx.db.lot.findMany({
    where: {
      status: "RELEASED",
      productId: { in: lots.map((l) => l.productId) },
      expiryDate: { gt: now },
    },
    select: { id: true, productId: true, expiryDate: true, lotNumber: true },
  });
  const inShipment = new Set(ids);
  const fefoSkipped = lots
    .map((lot) => ({ lot, earlier: fefoEarlierLot(lot, released, inShipment) }))
    .filter((x) => x.earlier);
  const fefoJustification = input.fefoJustification?.trim() || null;
  if (fefoSkipped.length > 0 && (!fefoJustification || fefoJustification.length < 10))
    throw new ServiceError(
      "fefo_justification_required",
      fefoSkipped
        .map((x) => `${x.lot.lotNumber}→${released.find((r) => r.id === x.earlier!.id)?.lotNumber}`)
        .join(", "),
    );
  const requiresColdChain = lots.some((l) => l.product.requiresColdChain);

  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "shipment", "DES");
      const shipment = await tx.shipment.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          customer,
          destination,
          carrier,
          requiresColdChain,
          shippedAt,
          fefoJustification: fefoSkipped.length > 0 ? fefoJustification : null,
          recordedById: ctx.actor.id,
        },
      });
      for (const l of input.lines) {
        await tx.shipmentLine.create({
          data: {
            organizationId: ctx.actor.organizationId,
            shipmentId: shipment.id,
            lotId: l.lotId,
            quantity: l.quantity,
            unit: l.unit.trim(),
          },
        });
      }
      await logAudit(
        {
          ...auditBase(ctx),
          action: "shipment.create",
          entityType: SHIPMENT_ENTITY,
          entityId: shipment.id,
          after: {
            code,
            customer,
            destination,
            carrier,
            requiresColdChain,
            lines: input.lines.map((l) => ({
              lot: lots.find((x) => x.id === l.lotId)?.lotNumber,
              quantity: l.quantity,
              unit: l.unit,
            })),
            fefoSkipped: fefoSkipped.map((x) => x.lot.lotNumber),
          },
          reason: fefoSkipped.length > 0 ? (fefoJustification ?? undefined) : undefined,
        },
        tx,
      );
      return shipment;
    }),
  );
}

export type DeliveryInput = {
  deliveredAt: string;
  temperatureOk?: boolean | null;
  notes?: string | null;
};

/** Confirmación de entrega. Una entrega con temperatura fuera de rango queda como incidencia, con notas. */
export async function confirmDelivery(ctx: ServiceContext, id: string, input: DeliveryInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const s = await ctx.db.shipment.findUnique({ where: { id } });
  if (!s) throw new ServiceError("not_found");
  if (s.status !== "SHIPPED") throw new ServiceError("invalid_state");
  const deliveredAt = await parseDay(ctx, input.deliveredAt, { notFuture: true });
  if (deliveredAt < s.shippedAt) throw new ServiceError("invalid_date");
  if (s.requiresColdChain && input.temperatureOk == null)
    throw new ServiceError("cold_chain_data_required");
  const incident = input.temperatureOk === false;
  const notes = incident
    ? requireText(input.notes, "comment_required", 3)
    : input.notes?.trim() || null;
  const status = incident ? "INCIDENT" : "DELIVERED";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.shipment.update({
      where: { id },
      data: {
        status,
        deliveredAt,
        deliveryTemperatureOk: input.temperatureOk ?? null,
        deliveryNotes: notes,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "shipment.deliver",
        entityType: SHIPMENT_ENTITY,
        entityId: id,
        before: { status: s.status },
        after: { status, deliveredAt, temperatureOk: input.temperatureOk ?? null, notes },
      },
      tx,
    );
    return updated;
  });
}
