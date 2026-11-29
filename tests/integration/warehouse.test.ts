import { beforeAll, describe, expect, it } from "vitest";
import {
  createArea,
  getArea,
  importDataloggerCsv,
  recordManualReading,
  recordReadings,
  updateArea,
} from "@/features/warehouse/areas";
import {
  assessExcursion,
  getExcursion,
  openDeviationFromExcursion,
} from "@/features/warehouse/excursions";
import { createProduct, expiryAlerts, updateProduct } from "@/features/warehouse/products";
import { createReceipt, decideReceipt } from "@/features/warehouse/receipts";
import { confirmDelivery, createShipment } from "@/features/warehouse/shipments";
import { createReturn, decideReturn } from "@/features/warehouse/returns";
import {
  closeRecall,
  createRecall,
  getRecall,
  notifyAuthority,
  updateRecallLine,
} from "@/features/warehouse/recalls";
import { warehouseDashboard } from "@/features/warehouse/dashboard";
import { todayInZone } from "@/lib/dates";
import { createOrg, createUser, ctxFor, PASSWORD, prisma } from "./helpers";

const today = () => todayInZone("America/Guayaquil");
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const NOW = Math.floor(Date.now() / 60_000) * 60_000;
const hoursAgo = (n: number) => new Date(NOW - n * 3_600_000);

async function setup() {
  const org = await createOrg("ALM");
  const process = await prisma.process.create({
    data: { organizationId: org.id, code: "ALM", name: "Almacén" },
  });
  const keeper = await createUser(org.id, "bodega", "USUARIO", {
    permissions: ["WAREHOUSE_MANAGE"],
  });
  const qa = await createUser(org.id, "qa", "USUARIO", { permissions: ["QA_APPROVE"] });
  const both = await createUser(org.id, "mixto", "USUARIO", {
    permissions: ["WAREHOUSE_MANAGE", "QA_APPROVE"],
  });
  const viewer = await createUser(org.id, "visor");
  const sensor = await prisma.equipment.create({
    data: {
      organizationId: org.id,
      code: "TER-001",
      name: "Termohigrómetro",
      equipmentType: "Termohigrómetro",
      processId: process.id,
      ownerId: keeper.id,
      criticality: "HIGH",
      status: "IN_SERVICE",
      calibrationIntervalMonths: 12,
      nextCalibrationDue: new Date(Date.now() + 30 * 86_400_000),
    },
  });
  const cold = await createArea(ctxFor(keeper), {
    code: "cf-01",
    name: "Cámara fría",
    type: "COLD",
    tempMin: 2,
    tempMax: 8,
    sensorEquipmentId: sensor.id,
    responsibleId: keeper.id,
  });
  const product = await createProduct(ctxFor(keeper), {
    code: "pt-01",
    name: "Paracetamol 500 mg",
    requiresColdChain: false,
    sanitaryRegistration: "RS-001",
    registrationExpiry: inDays(60),
  });
  const coldProduct = await createProduct(ctxFor(keeper), {
    code: "PT-02",
    name: "Vacuna",
    requiresColdChain: true,
  });
  return { org, process, keeper, qa, both, viewer, sensor, cold, product, coldProduct };
}

type S = Awaited<ReturnType<typeof setup>>;

async function receiveAndRelease(s: S, lotNumber: string, expiry: string, quantity = 100) {
  const receipt = await createReceipt(ctxFor(s.keeper), {
    source: "SUPPLIER",
    supplier: "Proveedor",
    productId: s.product.id,
    lotNumber,
    expiryDate: expiry,
    quantity,
    unit: "cajas",
    receivedAt: today(),
    packagingOk: true,
    documentationOk: true,
  });
  await decideReceipt(ctxFor(s.qa), receipt.id, { decision: "release", password: PASSWORD });
  return prisma.lot.findUniqueOrThrow({ where: { id: receipt.lotId } });
}

describe("almacén BPADT: áreas, lecturas y excursiones", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("áreas: permiso, código único, límites válidos y cambios con motivo", async () => {
    expect(s.cold.code).toBe("CF-01");
    await expect(
      createArea(ctxFor(s.viewer), {
        code: "X1",
        name: "Área",
        type: "AMBIENT",
        responsibleId: s.keeper.id,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      createArea(ctxFor(s.keeper), {
        code: "CF-01",
        name: "Otra",
        type: "AMBIENT",
        responsibleId: s.keeper.id,
      }),
    ).rejects.toMatchObject({ code: "area_code_taken" });
    await expect(
      createArea(ctxFor(s.keeper), {
        code: "B2",
        name: "Mal",
        type: "AMBIENT",
        tempMin: 25,
        tempMax: 15,
        responsibleId: s.keeper.id,
      }),
    ).rejects.toMatchObject({ code: "limits_invalid" });
    const input = {
      name: "Cámara fría",
      type: "COLD" as const,
      tempMin: 2,
      tempMax: 8,
      sensorEquipmentId: s.sensor.id,
      responsibleId: s.keeper.id,
    };
    await expect(
      updateArea(ctxFor(s.keeper), s.cold.id, { ...input, tempMax: 9 }, ""),
    ).rejects.toMatchObject({ code: "reason_required" });
    await updateArea(
      ctxFor(s.keeper),
      s.cold.id,
      { ...input, tempMax: 9 },
      "Recalificación térmica",
    );
    await updateArea(ctxFor(s.keeper), s.cold.id, input, "Vuelta a límites validados");
    const log = await prisma.auditLog.findFirst({
      where: { entityId: s.cold.id, action: "area.update" },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.reason).toBe("Vuelta a límites validados");
  });

  it("lecturas fuera de rango abren una excursión, que termina al volver al rango; duplicados ignorados", async () => {
    const res = await recordReadings(
      ctxFor(s.keeper),
      s.cold.id,
      [
        { readAt: hoursAgo(5), temperature: 5, humidity: null },
        { readAt: hoursAgo(4), temperature: 9.5, humidity: null },
        { readAt: hoursAgo(3), temperature: 11, humidity: null },
        { readAt: hoursAgo(2), temperature: 6, humidity: null },
      ],
      "DATALOGGER",
    );
    expect(res).toMatchObject({ created: 4, skipped: 0, outOfRange: 2 });
    expect(res.excursionsOpened).toHaveLength(1);
    const exc = await prisma.excursion.findFirstOrThrow({ where: { areaId: s.cold.id } });
    expect(exc).toMatchObject({
      readingsCount: 2,
      minTemperature: 9.5,
      maxTemperature: 11,
      status: "OPEN",
    });
    expect(exc.endAt?.getTime()).toBe(hoursAgo(2).getTime());
    expect(exc.code).toMatch(/^EXC-\d{4}-0001$/);
    const again = await recordReadings(
      ctxFor(s.keeper),
      s.cold.id,
      [{ readAt: hoursAgo(2), temperature: 6, humidity: null }],
      "MANUAL",
    );
    expect(again).toMatchObject({ created: 0, skipped: 1 });
    const readings = await prisma.environmentalReading.findMany({ where: { areaId: s.cold.id } });
    expect(readings.every((r) => r.sensorCalibrationValid === true)).toBe(true);
    // Las lecturas son de solo inserción.
    await expect(
      prisma.environmentalReading.update({
        where: { id: readings[0]!.id },
        data: { temperature: 1 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.environmentalReading.delete({ where: { id: readings[0]!.id } }),
    ).rejects.toThrow();
  });

  it("lectura manual en hora local, no futura; CSV inválido se rechaza completo", async () => {
    await expect(
      recordManualReading(ctxFor(s.keeper), {
        areaId: s.cold.id,
        readAt: `${inDays(2)}T10:00`,
        temperature: 5,
        humidity: null,
      }),
    ).rejects.toMatchObject({ code: "date_in_future" });
    await expect(
      recordManualReading(ctxFor(s.keeper), {
        areaId: s.cold.id,
        readAt: "ayer",
        temperature: 5,
        humidity: null,
      }),
    ).rejects.toMatchObject({ code: "invalid_date" });
    const csvBad = "fecha;temperatura\n01/01/2026 10:00;5,1\nxx;7\n";
    await expect(importDataloggerCsv(ctxFor(s.keeper), s.cold.id, csvBad)).rejects.toMatchObject({
      code: "csv_invalid",
    });
    const csv = "fecha,temperatura,humedad\n2026-01-01 10:00,4.1,50\n2026-01-01 10:15,4.3,51\n";
    const res = await importDataloggerCsv(ctxFor(s.keeper), s.cold.id, csv);
    expect(res).toMatchObject({ created: 2, outOfRange: 0 });
    const r = await prisma.environmentalReading.findFirstOrThrow({
      where: { areaId: s.cold.id, temperature: 4.1 },
    });
    expect(r.readAt.toISOString()).toBe("2026-01-01T15:00:00.000Z"); // Guayaquil UTC-5
  });

  it("evaluación de excursión por QA con firma; cuarentena de lotes y desviación vinculada", async () => {
    const lot = await receiveAndRelease(s, "L-EXC", inDays(400));
    const exc = await prisma.excursion.findFirstOrThrow({ where: { areaId: s.cold.id } });
    await expect(
      assessExcursion(ctxFor(s.keeper), exc.id, {
        productImpact: "Sin impacto en estabilidad",
        decision: "NO_IMPACT",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      assessExcursion(ctxFor(s.qa), exc.id, {
        productImpact: "Exposición > 2 h",
        decision: "QUARANTINE",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "affected_lots_required" });
    await expect(
      assessExcursion(ctxFor(s.qa), exc.id, {
        productImpact: "Exposición > 2 h",
        affectedLots: "L-EXC",
        decision: "QUARANTINE",
        password: "mala",
      }),
    ).rejects.toMatchObject({ code: "signature_password_invalid" });
    await assessExcursion(ctxFor(s.qa), exc.id, {
      productImpact: "Exposición de 2 h a 11 °C; se evalúa con estabilidad",
      affectedLots: "L-EXC",
      decision: "QUARANTINE",
      password: PASSWORD,
    });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe(
      "QUARANTINE",
    );
    const detail = await getExcursion(ctxFor(s.qa).db, exc.id);
    expect(detail?.status).toBe("CLOSED");
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["APPROVED"]);
    expect(detail?.readings).toHaveLength(2);
    const dev = await openDeviationFromExcursion(ctxFor(s.qa), exc.id, s.process.id);
    expect(dev.category).toBe("STORAGE_TRANSPORT");
    await expect(
      openDeviationFromExcursion(ctxFor(s.qa), exc.id, s.process.id),
    ).rejects.toMatchObject({
      code: "deviation_already_linked",
    });
  });

  it("excursión en curso no se evalúa", async () => {
    await recordReadings(
      ctxFor(s.keeper),
      s.cold.id,
      [{ readAt: hoursAgo(1), temperature: 12, humidity: null }],
      "MANUAL",
    );
    const open = await prisma.excursion.findFirstOrThrow({
      where: { areaId: s.cold.id, endAt: null },
    });
    await expect(
      assessExcursion(ctxFor(s.qa), open.id, {
        productImpact: "Pendiente de cierre",
        decision: "NO_IMPACT",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "excursion_ongoing" });
    const area = await getArea(ctxFor(s.keeper).db, s.cold.id);
    expect(area?.excursions.length).toBe(2);
  });
});

describe("almacén BPADT: recepción, despacho FEFO, devoluciones y retiros", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("recepción en cuarentena y decisión de QA con segregación y condiciones", async () => {
    await expect(
      createReceipt(ctxFor(s.keeper), {
        source: "SUPPLIER",
        supplier: "Prov",
        productId: s.coldProduct.id,
        lotNumber: "V1",
        expiryDate: inDays(300),
        quantity: 10,
        unit: "viales",
        receivedAt: today(),
        packagingOk: true,
        documentationOk: true,
      }),
    ).rejects.toMatchObject({ code: "cold_chain_data_required" });
    await expect(
      createReceipt(ctxFor(s.keeper), {
        source: "SUPPLIER",
        supplier: "Prov",
        productId: s.product.id,
        lotNumber: "OLD",
        expiryDate: today(),
        quantity: 10,
        unit: "cajas",
        receivedAt: today(),
        packagingOk: true,
        documentationOk: true,
      }),
    ).rejects.toMatchObject({ code: "lot_expired" });
    const bad = await createReceipt(ctxFor(s.both), {
      source: "SUPPLIER",
      supplier: "Prov",
      productId: s.product.id,
      lotNumber: "l-bad",
      expiryDate: inDays(300),
      quantity: 10,
      unit: "cajas",
      receivedAt: today(),
      packagingOk: false,
      documentationOk: true,
    });
    expect(bad.code).toMatch(/^REC-\d{4}-0001$/);
    const lot = await prisma.lot.findUniqueOrThrow({ where: { id: bad.lotId } });
    expect(lot).toMatchObject({ lotNumber: "L-BAD", status: "QUARANTINE" });
    await expect(
      decideReceipt(ctxFor(s.both), bad.id, {
        decision: "reject",
        comment: "Caja rota",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({
      code: "segregation_of_duties",
    });
    await expect(
      decideReceipt(ctxFor(s.qa), bad.id, { decision: "release", password: PASSWORD }),
    ).rejects.toMatchObject({
      code: "receipt_conditions_not_met",
    });
    await decideReceipt(ctxFor(s.qa), bad.id, {
      decision: "reject",
      comment: "Embalaje dañado",
      password: PASSWORD,
    });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: bad.lotId } })).status).toBe(
      "REJECTED",
    );
    await expect(
      createReceipt(ctxFor(s.keeper), {
        source: "SUPPLIER",
        supplier: "Prov",
        productId: s.product.id,
        lotNumber: "L-BAD",
        expiryDate: inDays(300),
        quantity: 5,
        unit: "cajas",
        receivedAt: today(),
        packagingOk: true,
        documentationOk: true,
      }),
    ).rejects.toMatchObject({ code: "lot_blocked" });
    await expect(
      createReceipt(ctxFor(s.keeper), {
        source: "SUPPLIER",
        supplier: "Prov",
        productId: s.product.id,
        lotNumber: "L-BAD",
        expiryDate: inDays(200),
        quantity: 5,
        unit: "cajas",
        receivedAt: today(),
        packagingOk: true,
        documentationOk: true,
      }),
    ).rejects.toMatchObject({ code: "lot_expiry_mismatch" });
  });

  it("despacho: solo lotes liberados, FEFO con justificación y entrega con incidencia", async () => {
    const early = await receiveAndRelease(s, "L-EARLY", inDays(200));
    const late = await receiveAndRelease(s, "L-LATE", inDays(500));
    const quarantined = await createReceipt(ctxFor(s.keeper), {
      source: "PRODUCTION",
      productId: s.product.id,
      lotNumber: "L-Q",
      expiryDate: inDays(600),
      quantity: 10,
      unit: "cajas",
      receivedAt: today(),
      packagingOk: true,
      documentationOk: true,
    });
    const base = {
      customer: "Farmacia Uno",
      destination: "Quito",
      carrier: "Transporte A",
      shippedAt: today(),
    };
    await expect(
      createShipment(ctxFor(s.keeper), {
        ...base,
        lines: [{ lotId: quarantined.lotId, quantity: 1, unit: "cajas" }],
      }),
    ).rejects.toMatchObject({ code: "lot_not_released" });
    await expect(
      createShipment(ctxFor(s.keeper), {
        ...base,
        lines: [{ lotId: late.id, quantity: 5, unit: "cajas" }],
      }),
    ).rejects.toMatchObject({ code: "fefo_justification_required" });
    const justified = await createShipment(ctxFor(s.keeper), {
      ...base,
      fefoJustification: "El cliente exige vida útil mínima de 12 meses",
      lines: [{ lotId: late.id, quantity: 5, unit: "cajas" }],
    });
    expect(justified.fefoJustification).toContain("vida útil");
    const fefo = await createShipment(ctxFor(s.keeper), {
      ...base,
      customer: "Farmacia Dos",
      lines: [{ lotId: early.id, quantity: 20, unit: "cajas" }],
    });
    expect(fefo.code).toMatch(/^DES-\d{4}-0002$/);
    await expect(
      confirmDelivery(ctxFor(s.keeper), fefo.id, { deliveredAt: today(), temperatureOk: false }),
    ).rejects.toMatchObject({ code: "comment_required" });
    const incident = await confirmDelivery(ctxFor(s.keeper), fefo.id, {
      deliveredAt: today(),
      temperatureOk: false,
      notes: "Camión sin registro",
    });
    expect(incident.status).toBe("INCIDENT");
    const ok = await confirmDelivery(ctxFor(s.keeper), justified.id, { deliveredAt: today() });
    expect(ok.status).toBe("DELIVERED");
    await expect(
      confirmDelivery(ctxFor(s.keeper), justified.id, { deliveredAt: today() }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });

  it("devoluciones: cuarentena y decisión de QA (reintegro solo si conforme)", async () => {
    const lot = await prisma.lot.findFirstOrThrow({
      where: { organizationId: s.org.id, lotNumber: "L-EARLY" },
    });
    const damaged = await createReturn(ctxFor(s.keeper), {
      customer: "Farmacia Dos",
      lotId: lot.id,
      quantity: 2,
      unit: "cajas",
      reason: "Producto mal despachado",
      receivedAt: today(),
      conditionOk: false,
    });
    await expect(
      decideReturn(ctxFor(s.qa), damaged.id, {
        decision: "RESTOCKED",
        comment: "Reintegrar",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "return_conditions_not_met" });
    await decideReturn(ctxFor(s.qa), damaged.id, {
      decision: "DESTROYED",
      comment: "Envases dañados",
      password: PASSWORD,
    });
    const good = await createReturn(ctxFor(s.keeper), {
      customer: "Farmacia Dos",
      lotId: lot.id,
      quantity: 1,
      unit: "cajas",
      reason: "Exceso de pedido",
      receivedAt: today(),
      conditionOk: true,
    });
    await expect(
      decideReturn(ctxFor(s.keeper), good.id, {
        decision: "RESTOCKED",
        comment: "ok",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const restocked = await decideReturn(ctxFor(s.qa), good.id, {
      decision: "RESTOCKED",
      comment: "Íntegro y sellado",
      password: PASSWORD,
    });
    expect(restocked.status).toBe("RESTOCKED");
    expect(good.code).toMatch(/^DVL-\d{4}-0002$/);
  });

  it("retiro real: alcance por despachos, lote retirado, recuperación y cierre firmado", async () => {
    const lot = await prisma.lot.findFirstOrThrow({
      where: { organizationId: s.org.id, lotNumber: "L-EARLY" },
    });
    const mock = await createRecall(ctxFor(s.qa), {
      type: "MOCK",
      lotId: lot.id,
      reason: "Simulacro anual de retiro",
      classification: "CLASS_II",
      coordinatorId: s.qa.id,
    });
    expect(mock.code).toMatch(/^SIM-/);
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe("RELEASED");
    await expect(
      createRecall(ctxFor(s.keeper), {
        type: "REAL",
        lotId: lot.id,
        reason: "Resultado OOS",
        classification: "CLASS_II",
        coordinatorId: s.qa.id,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const recall = await createRecall(ctxFor(s.qa), {
      type: "REAL",
      lotId: lot.id,
      reason: "Resultado fuera de especificación en estabilidad",
      classification: "CLASS_II",
      coordinatorId: s.qa.id,
    });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe("RECALLED");
    const detail = await getRecall(ctxFor(s.qa).db, recall.id);
    expect(detail?.lines).toHaveLength(1);
    expect(detail?.recovery).toMatchObject({ shipped: 20, recovered: 0, percent: 0 });
    const line = detail!.lines[0]!;
    await expect(
      updateRecallLine(ctxFor(s.qa), line.id, { notified: false, quantityRecovered: 1 }),
    ).rejects.toMatchObject({ code: "customer_not_notified" });
    await expect(
      updateRecallLine(ctxFor(s.qa), line.id, { notified: true, quantityRecovered: 21 }),
    ).rejects.toMatchObject({ code: "quantity_invalid" });
    await updateRecallLine(ctxFor(s.qa), line.id, { notified: true, quantityRecovered: 18 });
    await expect(
      closeRecall(ctxFor(s.qa), recall.id, {
        conclusion: "Retiro completado con éxito",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({
      code: "authority_not_notified",
    });
    await notifyAuthority(ctxFor(s.qa), recall.id);
    await closeRecall(ctxFor(s.qa), recall.id, {
      conclusion: "Recuperado el 90 %; resto consumido",
      password: PASSWORD,
    });
    const closed = await getRecall(ctxFor(s.qa).db, recall.id);
    expect(closed?.status).toBe("CLOSED");
    expect(closed?.recovery.percent).toBe(90);
    expect(closed?.signatures.map((x) => x.meaning)).toEqual(["VERIFIED"]);
    await expect(
      createShipment(ctxFor(s.keeper), {
        customer: "Cliente X",
        destination: "Guayaquil",
        carrier: "Transporte Z",
        shippedAt: today(),
        lines: [{ lotId: lot.id, quantity: 1, unit: "cajas" }],
      }),
    ).rejects.toMatchObject({ code: "lot_not_released" });
  });

  it("productos, vencimientos y panel", async () => {
    await expect(
      updateProduct(
        ctxFor(s.keeper),
        s.product.id,
        { name: "Paracetamol", requiresColdChain: false, active: true },
        "",
      ),
    ).rejects.toMatchObject({ code: "reason_required" });
    await expect(
      createProduct(ctxFor(s.keeper), {
        code: "PT-01",
        name: "Duplicado",
        requiresColdChain: false,
      }),
    ).rejects.toMatchObject({ code: "product_code_taken" });
    const alerts = await expiryAlerts(ctxFor(s.keeper).db, 90);
    expect(alerts.registrations.map((p) => p.code)).toContain("PT-01");
    const dash = await warehouseDashboard(ctxFor(s.keeper).db);
    expect(dash.receiptsQuarantine).toBe(1); // L-Q
    expect(dash.openRecalls).toBe(1); // simulacro
  });

  it("aislamiento entre empresas", async () => {
    const other = await setup();
    const lot = await prisma.lot.findFirstOrThrow({
      where: { organizationId: s.org.id, lotNumber: "L-LATE" },
    });
    await expect(
      createShipment(ctxFor(other.keeper), {
        customer: "Cliente X",
        destination: "Guayaquil",
        carrier: "Transporte Z",
        shippedAt: today(),
        lines: [{ lotId: lot.id, quantity: 1, unit: "cajas" }],
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      recordReadings(
        ctxFor(other.keeper),
        s.cold.id,
        [{ readAt: hoursAgo(1), temperature: 5, humidity: null }],
        "MANUAL",
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createArea(ctxFor(other.keeper), {
        code: "Z9",
        name: "Área",
        type: "AMBIENT",
        sensorEquipmentId: s.sensor.id,
        responsibleId: other.keeper.id,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createRecall(ctxFor(other.qa), {
        type: "MOCK",
        lotId: lot.id,
        reason: "Simulacro cruzado",
        classification: "CLASS_III",
        coordinatorId: other.qa.id,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const dash = await warehouseDashboard(ctxFor(other.keeper).db);
    expect(dash.receiptsQuarantine).toBe(0);
    expect(dash.areas.map((a) => a.code)).toEqual(["CF-01"]);
    expect(dash.areas[0]!.id).toBe(other.cold.id);
  });
});
