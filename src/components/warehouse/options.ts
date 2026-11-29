import type { TenantDb } from "@/server/db/tenant-client";

/** Opciones para los selectores de los formularios de almacén. */
export function areaOptions(db: TenantDb) {
  return db.storageArea.findMany({
    where: { active: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
}

export function userOptions(db: TenantDb) {
  return db.user.findMany({
    where: { status: "ACTIVE", role: { not: "SUPER_ADMIN" } },
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
}

export function sensorOptions(db: TenantDb) {
  return db.equipment.findMany({
    where: { status: { not: "RETIRED" } },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
}

export function productOptions(db: TenantDb) {
  return db.product.findMany({
    where: { active: true },
    select: { id: true, code: true, name: true, requiresColdChain: true },
    orderBy: { code: "asc" },
  });
}

/** Lotes con producto, para despachos, devoluciones y retiros. */
export async function lotOptions(db: TenantDb, opts: { releasedOnly?: boolean } = {}) {
  const lots = await db.lot.findMany({
    where: opts.releasedOnly ? { status: "RELEASED", expiryDate: { gt: new Date() } } : {},
    include: { product: { select: { code: true, name: true } } },
    orderBy: [{ expiryDate: "asc" }],
    take: 500,
  });
  return lots.map((l) => ({
    id: l.id,
    label: `${l.product.code} · ${l.product.name} · ${l.lotNumber} (${l.expiryDate.toISOString().slice(0, 10)})`,
    status: l.status,
  }));
}
