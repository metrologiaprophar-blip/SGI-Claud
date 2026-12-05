import { beforeAll, describe, expect, it } from "vitest";
import {
  createBatchRecord,
  decideBatch,
  getBatchRecord,
  saveBatchReview,
  submitBatchRecord,
} from "@/features/batch-release/service";
import { BATCH_CHECKLIST } from "@/features/batch-release/rules";
import {
  closeLabInvestigation,
  completePhase1,
  completePhase2,
  createLabInvestigation,
  getLabInvestigation,
} from "@/features/lab-investigations/service";
import {
  approveProtocol,
  cancelValidation,
  createValidation,
  decideReport,
  getValidation,
  recordExecution,
  revalidationsDue,
} from "@/features/validations/service";
import {
  createPoint,
  getPoint,
  recordResult,
  updatePoint,
} from "@/features/env-monitoring/service";
import { createReceipt, decideReceipt } from "@/features/warehouse/receipts";
import { localDateTimeInZone, todayInZone } from "@/lib/dates";
import { createOrg, createUser, ctxFor, PASSWORD, prisma } from "./helpers";

const TZ = "America/Guayaquil";
const today = () => todayInZone(TZ);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const allOk = BATCH_CHECKLIST.map((key) => ({ key, result: "OK" as const, comment: null }));

async function setup() {
  const org = await createOrg("F8");
  const [pro, cc] = await Promise.all([
    prisma.process.create({ data: { organizationId: org.id, code: "PRO", name: "Producción" } }),
    prisma.process.create({
      data: { organizationId: org.id, code: "CC", name: "Control de Calidad" },
    }),
  ]);
  const prod = await createUser(org.id, "produccion", "USUARIO", {
    permissions: ["PRODUCTION_MANAGE"],
  });
  const qc = await createUser(org.id, "analista", "USUARIO", { permissions: ["QC_MANAGE"] });
  const qa = await createUser(org.id, "qa", "USUARIO", { permissions: ["QA_APPROVE"] });
  const val = await createUser(org.id, "validacion", "USUARIO", {
    permissions: ["VALIDATION_MANAGE"],
  });
  const keeper = await createUser(org.id, "bodega", "USUARIO", {
    permissions: ["WAREHOUSE_MANAGE"],
  });
  const operator = await createUser(org.id, "operario");
  const product = await prisma.product.create({
    data: { organizationId: org.id, code: "PT-1", name: "Paracetamol 500 mg" },
  });
  return { org, pro, cc, prod, qc, qa, val, keeper, operator, product };
}
type S = Awaited<ReturnType<typeof setup>>;

const newBatch = (s: S, lotNumber: string) =>
  createBatchRecord(ctxFor(s.prod), {
    productId: s.product.id,
    lotNumber,
    manufacturedAt: daysAgo(2),
    expiryDate: inDays(700),
    batchSize: 100000,
    unit: "tabletas",
    theoreticalYield: 100000,
  });

describe("expediente y liberación de lotes", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("revisión, rendimiento, segregación y liberación; recepción en bodega solo tras liberar", async () => {
    await expect(newBatch({ ...s, prod: s.operator }, "L1")).rejects.toMatchObject({
      code: "forbidden",
    });
    const batch = await newBatch(s, "l-100");
    expect(batch.code).toMatch(/^LIB-\d{4}-0001$/);
    await expect(newBatch(s, "L-100")).rejects.toMatchObject({ code: "batch_exists" });
    const lot = await prisma.lot.findUniqueOrThrow({ where: { id: batch.lotId } });
    expect(lot).toMatchObject({ lotNumber: "L-100", status: "QUARANTINE" });
    await expect(
      saveBatchReview(ctxFor(s.prod), batch.id, {
        actualYield: 93000,
        checklist: [{ key: "ipcInSpec", result: "NOT_OK" }],
      }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await saveBatchReview(ctxFor(s.prod), batch.id, { actualYield: 93000, checklist: allOk });
    await expect(submitBatchRecord(ctxFor(s.prod), batch.id, PASSWORD)).rejects.toMatchObject({
      code: "yield_out_of_limits",
    });
    await saveBatchReview(ctxFor(s.prod), batch.id, {
      actualYield: 98500,
      checklist: allOk,
      notes: "Sin novedades",
    });
    await submitBatchRecord(ctxFor(s.prod), batch.id, PASSWORD);
    // La bodega recibe el lote fabricado, pero no puede liberarlo antes que QA en el expediente.
    const receipt = await createReceipt(ctxFor(s.keeper), {
      source: "PRODUCTION",
      productId: s.product.id,
      lotNumber: "L-100",
      expiryDate: inDays(700),
      quantity: 98500,
      unit: "tabletas",
      receivedAt: today(),
      packagingOk: true,
      documentationOk: true,
    });
    await expect(
      decideReceipt(ctxFor(s.qa), receipt.id, { decision: "release", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "batch_not_released" });
    await expect(
      decideBatch(ctxFor(s.qa), batch.id, { decision: "return", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await decideBatch(ctxFor(s.qa), batch.id, { decision: "release", password: PASSWORD });
    const detail = await getBatchRecord(ctxFor(s.qa).db, batch.id);
    expect(detail).toMatchObject({ status: "RELEASED", lot: { status: "RELEASED" } });
    expect(detail?.yield.pct).toBe(98.5);
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "APPROVED"]);
    await decideReceipt(ctxFor(s.qa), receipt.id, { decision: "release", password: PASSWORD });
  });

  it("OOS abierto bloquea la liberación; rechazo del lote", async () => {
    const batch = await newBatch(s, "L-200");
    await saveBatchReview(ctxFor(s.prod), batch.id, { actualYield: 99000, checklist: allOk });
    await submitBatchRecord(ctxFor(s.prod), batch.id, PASSWORD);
    const oos = await createLabInvestigation(ctxFor(s.qc), {
      type: "OOS",
      lotId: batch.lotId,
      test: "Valoración",
      specification: "95,0–105,0 %",
      lowerLimit: 95,
      upperLimit: 105,
      result: 92.1,
      unit: "%",
      analystId: s.qc.id,
      detectedAt: today(),
    });
    await expect(
      decideBatch(ctxFor(s.qa), batch.id, { decision: "release", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "lot_has_open_issues" });
    await decideBatch(ctxFor(s.qa), batch.id, {
      decision: "reject",
      comment: "OOS en valoración",
      password: PASSWORD,
    });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: batch.lotId } })).status).toBe(
      "REJECTED",
    );
    expect(oos.code).toMatch(/^OOS-\d{4}-0001$/);
  });
});

describe("investigaciones OOS/OOT", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("OOS confirmado: bloquea el lote, fase I sin error abre desviación, fase II y cierre → lote rechazado", async () => {
    const lot = await prisma.lot.create({
      data: {
        organizationId: s.org.id,
        productId: s.product.id,
        lotNumber: "L-OOS",
        expiryDate: new Date(Date.now() + 400 * 86_400_000),
        status: "RELEASED",
      },
    });
    const base = {
      lotId: lot.id,
      test: "Disolución",
      specification: "Q ≥ 80 %",
      lowerLimit: 80,
      result: 85,
      unit: "%",
      analystId: s.qc.id,
      detectedAt: today(),
    };
    await expect(
      createLabInvestigation(ctxFor(s.qc), { ...base, type: "OOS" }),
    ).rejects.toMatchObject({ code: "result_within_spec" });
    await expect(
      createLabInvestigation(ctxFor(s.qc), { ...base, type: "OOS", lowerLimit: null, result: 70 }),
    ).rejects.toMatchObject({ code: "limits_required" });
    const inv = await createLabInvestigation(ctxFor(s.qc), { ...base, type: "OOS", result: 72 });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe(
      "QUARANTINE",
    );
    await expect(
      completePhase1(ctxFor(s.qc), inv.id, {
        findings: "Revisión de cálculos, estándares y equipo sin error",
        labError: false,
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "process_required" });
    await completePhase1(ctxFor(s.qc), inv.id, {
      findings: "Revisión de cálculos, estándares y equipo sin error",
      labError: false,
      processId: s.cc.id,
      password: PASSWORD,
    });
    let detail = await getLabInvestigation(ctxFor(s.qc).db, inv.id);
    expect(detail?.status).toBe("PHASE_II");
    expect(detail?.deviation?.code).toMatch(/^DEV-/);
    await completePhase2(ctxFor(s.qc), inv.id, {
      findings: "Granulación con humedad alta en el lote",
      rootCause: "Secado insuficiente",
      conclusion: "CONFIRMED",
      password: PASSWORD,
    });
    await expect(
      closeLabInvestigation(ctxFor(s.qc), inv.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await closeLabInvestigation(ctxFor(s.qa), inv.id, { decision: "approve", password: PASSWORD });
    detail = await getLabInvestigation(ctxFor(s.qa).db, inv.id);
    expect(detail?.status).toBe("CLOSED");
    expect(detail?.lot?.status).toBe("REJECTED");
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "AUTHORED", "APPROVED"]);
  });

  it("OOS invalidado por error de laboratorio: el lote recupera su estado; OOT sin bloqueo", async () => {
    const lot = await prisma.lot.create({
      data: {
        organizationId: s.org.id,
        productId: s.product.id,
        lotNumber: "L-ERR",
        expiryDate: new Date(Date.now() + 400 * 86_400_000),
        status: "RELEASED",
      },
    });
    const inv = await createLabInvestigation(ctxFor(s.qc), {
      type: "OOS",
      lotId: lot.id,
      test: "Valoración",
      specification: "95–105 %",
      lowerLimit: 95,
      upperLimit: 105,
      result: 110,
      unit: "%",
      analystId: s.qc.id,
      detectedAt: today(),
    });
    await completePhase1(ctxFor(s.qc), inv.id, {
      findings: "Dilución incorrecta del estándar confirmada",
      labError: true,
      retestResults: "Reanálisis: 99,8 %",
      password: PASSWORD,
    });
    await expect(
      closeLabInvestigation(ctxFor(s.qa), inv.id, { decision: "return", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await closeLabInvestigation(ctxFor(s.qa), inv.id, { decision: "approve", password: PASSWORD });
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe("RELEASED");
    const oot = await createLabInvestigation(ctxFor(s.qc), {
      type: "OOT",
      lotId: lot.id,
      test: "Impureza A (estabilidad 12 m)",
      specification: "≤ 0,5 %",
      upperLimit: 0.5,
      result: 0.42,
      unit: "%",
      analystId: s.qc.id,
      detectedAt: today(),
    });
    expect(oot.code).toMatch(/^OOT-/);
    expect((await prisma.lot.findUniqueOrThrow({ where: { id: lot.id } })).status).toBe("RELEASED");
  });
});

describe("validaciones", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("protocolo aprobado por QA, ejecución firmada, informe aprobado y revalidación", async () => {
    const base = {
      type: "COMPUTERIZED_SYSTEM" as const,
      title: "Validación del SGI Cloud",
      scope: "Módulos GMP y firma electrónica",
      processId: s.pro.id,
      protocolRef: "PV-SC-001",
      acceptanceCriteria: "Todas las pruebas de IQ/OQ/PQ conformes",
      revalidationMonths: 24,
    };
    await expect(createValidation(ctxFor(s.val), base)).rejects.toMatchObject({
      code: "gamp_category_required",
    });
    const v = await createValidation(ctxFor(s.val), { ...base, gampCategory: 4 });
    expect(v.code).toMatch(/^VAL-\d{4}-0001$/);
    await expect(
      recordExecution(ctxFor(s.val), v.id, {
        executedAt: today(),
        results: "Pruebas ejecutadas sin errores",
        conclusion: "Sistema validado para su uso",
        passed: true,
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await approveProtocol(ctxFor(s.qa), v.id, PASSWORD);
    await recordExecution(ctxFor(s.val), v.id, {
      executedAt: today(),
      results: "48 pruebas ejecutadas, 48 conformes",
      conclusion: "El sistema cumple los criterios",
      passed: true,
      password: PASSWORD,
    });
    await decideReport(ctxFor(s.qa), v.id, { decision: "approve", password: PASSWORD });
    const detail = await getValidation(ctxFor(s.qa).db, v.id);
    expect(detail?.status).toBe("VALIDATED");
    expect(detail?.revalidationDue).toBeTruthy();
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["APPROVED", "AUTHORED", "APPROVED"]);
    expect(await revalidationsDue(ctxFor(s.qa).db, 800)).toHaveLength(1);
    const failed = await createValidation(ctxFor(s.val), {
      ...base,
      type: "CLEANING",
      title: "Limpieza del encapsulador",
      revalidationMonths: null,
    });
    await approveProtocol(ctxFor(s.qa), failed.id, PASSWORD);
    await recordExecution(ctxFor(s.val), failed.id, {
      executedAt: today(),
      results: "Residuo de activo en hisopado 3 fuera de límite",
      conclusion: "No cumple el criterio de aceptación",
      passed: false,
      password: PASSWORD,
    });
    await decideReport(ctxFor(s.qa), failed.id, { decision: "approve", password: PASSWORD });
    expect((await getValidation(ctxFor(s.qa).db, failed.id))?.status).toBe("FAILED");
    const draft = await createValidation(ctxFor(s.val), {
      ...base,
      type: "PROCESS",
      title: "Validación de proceso",
    });
    await expect(approveProtocol(ctxFor(s.val), draft.id, PASSWORD)).rejects.toMatchObject({
      code: "forbidden",
    });
    await cancelValidation(ctxFor(s.val), draft.id, "Se reemplaza por otro protocolo");
  });
});

describe("monitoreo ambiental", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("límites del Anexo 1 por defecto, alerta con comentario y acción que abre desviación", async () => {
    const point = await createPoint(ctxFor(s.prod), {
      code: "em-b-1",
      name: "Llenado – sedimentación",
      room: "Llenado",
      grade: "B",
      testType: "SETTLE_PLATE",
      alertLimit: 3,
      processId: s.pro.id,
    });
    expect(point).toMatchObject({ code: "EM-B-1", actionLimit: 5, unit: "UFC/4 h" });
    await expect(
      createPoint(ctxFor(s.prod), {
        code: "EM-X",
        name: "Guante grado C",
        room: "Prep",
        grade: "C",
        testType: "GLOVE_PRINT",
        processId: s.pro.id,
      }),
    ).rejects.toMatchObject({ code: "action_limit_required" });
    const now = localDateTimeInZone(TZ);
    await recordResult(ctxFor(s.qc), point.id, { sampledAt: now, value: 1 });
    await expect(
      recordResult(ctxFor(s.qc), point.id, { sampledAt: now, value: 4 }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await recordResult(ctxFor(s.qc), point.id, {
      sampledAt: now,
      value: 4,
      comment: "Tendencia en aumento, refuerzo de limpieza",
    });
    const action = await recordResult(ctxFor(s.qc), point.id, {
      sampledAt: now,
      value: 9,
      comment: "Intervención no planificada",
    });
    expect(action.status).toBe("ACTION");
    expect(action.deviationId).toBeTruthy();
    const detail = await getPoint(ctxFor(s.qc).db, point.id);
    expect(detail?.results.map((r) => r.status)).toEqual(
      expect.arrayContaining(["OK", "ALERT", "ACTION"]),
    );
    await expect(
      prisma.monitoringResult.update({ where: { id: action.id }, data: { value: 1 } }),
    ).rejects.toThrow();
    await expect(
      recordResult(ctxFor(s.operator), point.id, { sampledAt: now, value: 1 }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      updatePoint(
        ctxFor(s.prod),
        point.id,
        {
          name: "Llenado",
          room: "Llenado",
          grade: "B",
          testType: "SETTLE_PLATE",
          alertLimit: 6,
          actionLimit: 5,
          processId: s.pro.id,
          active: true,
        },
        "Ajuste",
      ),
    ).rejects.toMatchObject({ code: "limits_invalid" });
  });
});

describe("aislamiento entre empresas (fase 8)", () => {
  it("lotes, investigaciones, validaciones y puntos no se cruzan", async () => {
    const a = await setup();
    const b = await setup();
    const batch = await newBatch(a, "L-A");
    await expect(
      saveBatchReview(ctxFor(b.prod), batch.id, { actualYield: 1, checklist: [] }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createLabInvestigation(ctxFor(b.qc), {
        type: "OOT",
        lotId: batch.lotId,
        test: "pH",
        specification: "5–7",
        result: 6.9,
        unit: "pH",
        analystId: b.qc.id,
        detectedAt: today(),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createBatchRecord(ctxFor(b.prod), {
        productId: a.product.id,
        lotNumber: "X",
        manufacturedAt: daysAgo(1),
        expiryDate: inDays(300),
        batchSize: 1,
        unit: "u",
        theoreticalYield: 1,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createValidation(ctxFor(b.val), {
        type: "PROCESS",
        title: "Cruzada",
        scope: "Proceso ajeno",
        processId: a.pro.id,
        protocolRef: "P-1",
        acceptanceCriteria: "Criterio ajeno",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const point = await createPoint(ctxFor(a.prod), {
      code: "EM-A",
      name: "Punto A",
      room: "Sala A",
      grade: "C",
      testType: "ACTIVE_AIR",
      processId: a.pro.id,
    });
    await expect(
      recordResult(ctxFor(b.qc), point.id, { sampledAt: localDateTimeInZone(TZ), value: 1 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
