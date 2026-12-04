import type { TenantDb } from "@/server/db/tenant-client";
import { trainingMatrix } from "../training/service";

type Range = { gte: Date; lt: Date };
const count = <T extends string>(rows: { k: T }[], keys: readonly T[]) =>
  Object.fromEntries(keys.map((k) => [k, rows.filter((r) => r.k === k).length])) as Record<
    T,
    number
  >;

/**
 * Datos del sistema para la revisión por la dirección en el periodo [from, to): se guardan como fotografía
 * en la revisión (el registro no cambia aunque cambien los datos después).
 */
export async function buildReviewSnapshot(db: TenantDb, from: Date, to: Date, now = new Date()) {
  const r: Range = { gte: from, lt: to };
  const [
    deviations,
    capasOpened,
    capasClosed,
    capasOverdue,
    changes,
    complaints,
    audits,
    findings,
    partners,
    matrix,
    equipment,
    excursions,
    recalls,
    indicators,
    risks,
    previousActions,
  ] = await Promise.all([
    db.deviation.findMany({
      where: { detectedAt: r },
      select: { classification: true, status: true },
    }),
    db.capa.count({ where: { createdAt: r } }),
    db.capa.findMany({
      where: { closedAt: r, status: "CLOSED" },
      select: { closedAt: true, targetDate: true },
    }),
    db.capa.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, targetDate: { lt: now } } }),
    db.changeControl.findMany({ where: { createdAt: r }, select: { status: true } }),
    db.complaint.findMany({
      where: { receivedAt: r, status: { not: "CANCELLED" } },
      select: { category: true, justified: true },
    }),
    db.audit.findMany({
      where: { plannedDate: r, status: { not: "CANCELLED" } },
      select: { status: true, type: true },
    }),
    db.auditFinding.findMany({ where: { createdAt: r }, select: { type: true } }),
    db.partner.findMany({ where: { type: { not: "CUSTOMER" } }, select: { status: true } }),
    trainingMatrix(db),
    db.equipment.findMany({
      where: { status: { not: "RETIRED" }, calibrationIntervalMonths: { not: null } },
      select: { nextCalibrationDue: true },
    }),
    db.excursion.count({ where: { startAt: r } }),
    db.recall.findMany({ where: { startedAt: r }, select: { type: true } }),
    db.indicatorMeasurement.findMany({ where: { recordedAt: r }, select: { status: true } }),
    db.risk.findMany({ where: { status: { not: "CLOSED" } }, select: { level: true } }),
    db.qualityAction.count({ where: { reviewId: { not: null }, status: "PENDING" } }),
  ]);
  const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 1000) / 10);
  const onTime = capasClosed.filter(
    (c) => c.closedAt && c.closedAt.getTime() < c.targetDate.getTime() + 86_400_000,
  );
  return {
    generatedAt: now.toISOString(),
    deviations: {
      total: deviations.length,
      ...count(
        deviations.map((d) => ({ k: d.classification ?? "UNCLASSIFIED" })),
        ["MINOR", "MAJOR", "CRITICAL", "UNCLASSIFIED"],
      ),
      open: deviations.filter((d) => d.status !== "CLOSED" && d.status !== "CANCELLED").length,
    },
    capa: {
      opened: capasOpened,
      closed: capasClosed.length,
      onTimePct: pct(onTime.length, capasClosed.length),
      overdue: capasOverdue,
    },
    changes: { total: changes.length, closed: changes.filter((c) => c.status === "CLOSED").length },
    complaints: {
      total: complaints.length,
      justified: complaints.filter((c) => c.justified === true).length,
      adverseEvents: complaints.filter((c) => c.category === "ADVERSE_EVENT").length,
    },
    audits: {
      planned: audits.length,
      closed: audits.filter((a) => a.status === "CLOSED").length,
      authority: audits.filter((a) => a.type === "AUTHORITY").length,
      ...count(
        findings.map((f) => ({ k: f.type })),
        ["CRITICAL", "MAJOR", "MINOR", "OBSERVATION", "OPPORTUNITY"],
      ),
    },
    suppliers: count(
      partners.map((p) => ({ k: p.status })),
      ["APPROVED", "CONDITIONAL", "PENDING", "SUSPENDED", "DISQUALIFIED"],
    ),
    trainingCompliancePct: matrix.compliance,
    calibrationCompliancePct: pct(
      equipment.filter((e) => e.nextCalibrationDue && e.nextCalibrationDue >= now).length,
      equipment.length,
    ),
    excursions,
    recalls: {
      real: recalls.filter((x) => x.type === "REAL").length,
      mock: recalls.filter((x) => x.type === "MOCK").length,
    },
    indicators: count(
      indicators.map((m) => ({ k: m.status })),
      ["MET", "WARNING", "NOT_MET"],
    ),
    risks: count(
      risks.map((x) => ({ k: x.level })),
      ["HIGH", "MEDIUM", "LOW"],
    ),
    previousActionsPending: previousActions,
  };
}

export type ReviewSnapshot = Awaited<ReturnType<typeof buildReviewSnapshot>>;

/** Datos del año para la revisión anual de un producto (lotes, recepciones, despachos, quejas, devoluciones, retiros). */
export async function buildProductSnapshot(
  db: TenantDb,
  productId: string,
  from: Date,
  to: Date,
  now = new Date(),
) {
  const r: Range = { gte: from, lt: to };
  const lots = await db.lot.findMany({
    where: { productId },
    select: { id: true, lotNumber: true, status: true },
  });
  const lotIds = lots.map((l) => l.id);
  const lotNumbers = lots.map((l) => l.lotNumber);
  const [receipts, shipmentLines, complaints, returns, recalls] = await Promise.all([
    db.receipt.findMany({
      where: { lotId: { in: lotIds }, receivedAt: r },
      select: { status: true, lotId: true, quantity: true },
    }),
    db.shipmentLine.findMany({
      where: { lotId: { in: lotIds }, shipment: { shippedAt: r } },
      select: { quantity: true },
    }),
    db.complaint.findMany({
      where: {
        receivedAt: r,
        status: { not: "CANCELLED" },
        OR: [{ productId }, { lotNumber: { in: lotNumbers } }],
      },
      select: { code: true, category: true, justified: true, classification: true },
    }),
    db.productReturn.findMany({
      where: { lotId: { in: lotIds }, receivedAt: r },
      select: { status: true, quantity: true },
    }),
    db.recall.findMany({
      where: { lotId: { in: lotIds }, startedAt: r },
      select: { code: true, type: true, classification: true },
    }),
  ]);
  const receivedLots = new Set(receipts.map((x) => x.lotId));
  return {
    generatedAt: now.toISOString(),
    lots: {
      received: receivedLots.size,
      ...count(
        lots.filter((l) => receivedLots.has(l.id)).map((l) => ({ k: l.status })),
        ["RELEASED", "QUARANTINE", "REJECTED", "RECALLED"],
      ),
    },
    receipts: {
      total: receipts.length,
      ...count(
        receipts.map((x) => ({ k: x.status })),
        ["RELEASED", "QUARANTINE", "REJECTED"],
      ),
    },
    shippedQuantity: shipmentLines.reduce((s, l) => s + l.quantity, 0),
    complaints: {
      total: complaints.length,
      justified: complaints.filter((c) => c.justified === true).length,
      codes: complaints.map((c) => c.code),
    },
    returns: { total: returns.length, quantity: returns.reduce((s, x) => s + x.quantity, 0) },
    recalls: recalls.map((x) => ({ code: x.code, type: x.type, classification: x.classification })),
  };
}

export type ProductSnapshot = Awaited<ReturnType<typeof buildProductSnapshot>>;
