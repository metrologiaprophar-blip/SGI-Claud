import type { TenantDb } from "@/server/db/tenant-client";
import { listAreas } from "./areas";
import { expiryAlerts } from "./products";

/** Resumen de Almacén y distribución (BPADT) para la portada del área y el inicio. */
export async function warehouseDashboard(db: TenantDb) {
  const [
    areas,
    openExcursions,
    receiptsQuarantine,
    returnsPending,
    openRecalls,
    shipmentsInTransit,
    expiry,
  ] = await Promise.all([
    listAreas(db),
    db.excursion.count({ where: { status: "OPEN" } }),
    db.receipt.count({ where: { status: "QUARANTINE" } }),
    db.productReturn.count({ where: { status: { in: ["QUARANTINE", "INVESTIGATION"] } } }),
    db.recall.count({ where: { status: "OPEN" } }),
    db.shipment.count({ where: { status: "SHIPPED" } }),
    expiryAlerts(db, 90),
  ]);
  const active = areas.filter((a) => a.active);
  return {
    areas: active,
    openExcursions,
    receiptsQuarantine,
    returnsPending,
    openRecalls,
    shipmentsInTransit,
    sensorsInvalid: active.filter((a) => a.sensorValid === false).length,
    expiringLots: expiry.lots,
    expiringRegistrations: expiry.registrations,
  };
}
