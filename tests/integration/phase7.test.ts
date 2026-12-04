import { beforeAll, describe, expect, it } from "vitest";
import { createIssue, createParty, getContext, updateIssue } from "@/features/context/service";
import {
  approvePolicy,
  createPolicyDraft,
  getPolicies,
  updatePolicyDraft,
} from "@/features/policy/service";
import {
  createRisk,
  getRisk,
  reassessRisk,
  riskHeatmap,
  setRiskStatus,
  updateRisk,
} from "@/features/risks/service";
import {
  computeIndicatorValue,
  createIndicator,
  getIndicator,
  indicatorSummary,
  recordMeasurement,
} from "@/features/indicators/service";
import {
  cancelReview,
  createReview,
  decideReview,
  getReview,
  saveReview,
  submitReview,
} from "@/features/reviews/service";
import {
  createProductReview,
  decideProductReview,
  getProductReview,
  saveProductReview,
  submitProductReview,
} from "@/features/product-reviews/service";
import { addAction, completeAction } from "@/features/quality/actions-service";
import { createComplaint } from "@/features/complaints/service";
import { todayInZone } from "@/lib/dates";
import { createOrg, createUser, ctxFor, PASSWORD, prisma } from "./helpers";

const today = () => todayInZone("America/Guayaquil");
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const year = () => Number(today().slice(0, 4));

async function setup() {
  const org = await createOrg("F7");
  const process = await prisma.process.create({
    data: { organizationId: org.id, code: "GC", name: "Gestión de calidad" },
  });
  const sgi = await createUser(org.id, "sgi", "USUARIO", { permissions: ["SGI_MANAGE"] });
  const riskMgr = await createUser(org.id, "riesgos", "USUARIO", { permissions: ["RISK_MANAGE"] });
  const director = await createUser(org.id, "gerente", "USUARIO", {
    permissions: ["MANAGEMENT_APPROVE"],
  });
  const qa = await createUser(org.id, "qa", "USUARIO", { permissions: ["QA_APPROVE"] });
  const qa2 = await createUser(org.id, "qa2", "USUARIO", { permissions: ["QA_APPROVE"] });
  const operator = await createUser(org.id, "operario");
  return { org, process, sgi, riskMgr, director, qa, qa2, operator };
}
type S = Awaited<ReturnType<typeof setup>>;

describe("contexto y política", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("FODA y partes interesadas: permiso, desactivación sin borrar", async () => {
    await expect(
      createIssue(ctxFor(s.operator), {
        type: "THREAT",
        description: "Nueva regulación",
        standards: [],
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const issue = await createIssue(ctxFor(s.sgi), {
      type: "THREAT",
      description: "Cambios regulatorios de ARCSA",
      standards: ["GMP", "XX"],
    });
    expect(issue.standards).toEqual(["GMP"]);
    await updateIssue(ctxFor(s.sgi), issue.id, {
      type: "THREAT",
      description: "Cambios regulatorios de ARCSA",
      standards: ["GMP"],
      active: false,
    });
    await createParty(ctxFor(s.sgi), {
      name: "Pacientes",
      type: "EXTERNAL",
      needs: "Medicamentos seguros",
      standards: ["GMP"],
    });
    const ctx = await getContext(ctxFor(s.sgi).db);
    expect(ctx.issues).toHaveLength(0);
    expect(ctx.parties).toHaveLength(1);
    expect((await getContext(ctxFor(s.sgi).db, true)).issues).toHaveLength(1);
  });

  it("política: borrador, aprobación firmada por la dirección (segregación) y sustitución", async () => {
    const content =
      "PROPHAR se compromete a fabricar y distribuir medicamentos seguros, eficaces y de calidad.";
    const v1 = await createPolicyDraft(ctxFor(s.sgi), { title: "Política del SGI", content });
    await expect(
      createPolicyDraft(ctxFor(s.sgi), { title: "Otra", content }),
    ).rejects.toMatchObject({ code: "draft_exists" });
    await expect(approvePolicy(ctxFor(s.sgi), v1.id, PASSWORD)).rejects.toMatchObject({
      code: "forbidden",
    });
    await approvePolicy(ctxFor(s.director), v1.id, PASSWORD);
    await expect(
      createPolicyDraft(ctxFor(s.sgi), { title: "Política del SGI", content }),
    ).rejects.toMatchObject({ code: "change_summary_required" });
    const v2 = await createPolicyDraft(ctxFor(s.sgi), {
      title: "Política del SGI",
      content,
      changeSummary: "Incluye ISO 45001",
    });
    await updatePolicyDraft(ctxFor(s.sgi), v2.id, {
      title: "Política del SGI",
      content: `${content} Y la seguridad de los trabajadores.`,
      changeSummary: "Incluye ISO 45001",
    });
    await approvePolicy(ctxFor(s.director), v2.id, PASSWORD);
    const p = await getPolicies(ctxFor(s.operator).db);
    expect(p.current?.version).toBe(2);
    expect(p.history.map((h) => h.version)).toEqual([1]);
    expect(p.current?.signatures.map((x) => x.meaning)).toEqual(["APPROVED"]);
    const draft3 = await createPolicyDraft(ctxFor(s.director), {
      title: "Política",
      content,
      changeSummary: "Prueba de segregación",
    }).catch((e) => e);
    expect(draft3).toMatchObject({ code: "forbidden" });
  });
});

describe("riesgos ICH Q9", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("alta con evaluación inicial, acciones, reevaluación residual y cierre", async () => {
    const base = {
      title: "Contaminación cruzada en encapsulado",
      processId: s.process.id,
      category: "PRODUCT_QUALITY" as const,
      hazard: "Limpieza insuficiente entre productos",
      effect: "Producto contaminado",
      treatment: "MITIGATE" as const,
      ownerId: s.riskMgr.id,
      rationale: "Evaluación inicial del equipo multidisciplinario",
    };
    await expect(
      createRisk(ctxFor(s.riskMgr), { ...base, severity: 6, probability: 3, detectability: 3 }),
    ).rejects.toMatchObject({ code: "risk_score_invalid" });
    await expect(
      createRisk(ctxFor(s.riskMgr), {
        ...base,
        severity: 5,
        probability: 3,
        detectability: 3,
        treatment: "ACCEPT",
      }),
    ).rejects.toMatchObject({ code: "high_risk_not_acceptable" });
    const risk = await createRisk(ctxFor(s.riskMgr), {
      ...base,
      severity: 5,
      probability: 3,
      detectability: 3,
    });
    expect(risk).toMatchObject({ rpn: 45, level: "HIGH" });
    expect(risk.code).toMatch(/^RSK-\d{4}-0001$/);
    const action = await addAction(
      ctxFor(s.riskMgr),
      { riskId: risk.id },
      {
        description: "Validar la limpieza del encapsulador",
        responsibleId: s.riskMgr.id,
        dueDate: inDays(20),
      },
    );
    await expect(
      setRiskStatus(ctxFor(s.riskMgr), risk.id, "CLOSED", "Riesgo tratado"),
    ).rejects.toMatchObject({ code: "actions_pending" });
    await completeAction(ctxFor(s.riskMgr), action.id, "Validación de limpieza aprobada VL-001");
    await expect(
      setRiskStatus(ctxFor(s.riskMgr), risk.id, "CLOSED", "Riesgo tratado"),
    ).rejects.toMatchObject({ code: "high_risk_not_acceptable" });
    await reassessRisk(ctxFor(s.riskMgr), risk.id, {
      kind: "RESIDUAL",
      severity: 5,
      probability: 1,
      detectability: 2,
      rationale: "Limpieza validada",
    });
    await updateRisk(
      ctxFor(s.riskMgr),
      risk.id,
      {
        ...base,
        currentControls: "Limpieza validada",
        treatment: "ACCEPT",
        reviewDate: inDays(365),
      },
      "Riesgo residual aceptable",
    );
    await setRiskStatus(ctxFor(s.riskMgr), risk.id, "MONITORING", "Seguimiento anual");
    const detail = await getRisk(ctxFor(s.riskMgr).db, risk.id);
    expect(detail).toMatchObject({ status: "MONITORING", rpn: 10, level: "LOW" });
    expect(detail?.assessments.map((a) => a.kind)).toEqual(["RESIDUAL", "INITIAL"]);
    await expect(
      prisma.riskAssessment.update({
        where: { id: detail!.assessments[0]!.id },
        data: { rationale: "x" },
      }),
    ).rejects.toThrow();
    const heat = await riskHeatmap(ctxFor(s.riskMgr).db);
    expect(heat.byLevel.LOW).toBe(1);
    expect(heat.cells.get("5:1")).toBe(1);
  });
});

describe("indicadores", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("alta, medición con estado, corrección con motivo y cálculo automático", async () => {
    const base = {
      processId: s.process.id,
      standards: ["ISO9001"],
      unit: "%",
      formula: "a/b",
      frequency: "MONTHLY" as const,
      direction: "HIGHER_BETTER" as const,
      target: 95,
      ownerId: s.operator.id,
      source: "MANUAL" as const,
    };
    await expect(
      createIndicator(ctxFor(s.sgi), {
        ...base,
        code: "IND-1",
        name: "Entregas a tiempo",
        warning: 97,
      }),
    ).rejects.toMatchObject({ code: "warning_invalid" });
    const ind = await createIndicator(ctxFor(s.sgi), {
      ...base,
      code: "ind-otd",
      name: "Entregas a tiempo",
      warning: 90,
    });
    const period = today().slice(0, 7);
    await expect(
      recordMeasurement(ctxFor(s.operator), ind.id, { period: "2026-T1", value: 90 }),
    ).rejects.toMatchObject({ code: "invalid_period" });
    await expect(
      recordMeasurement(ctxFor(s.operator), ind.id, { period: `${year() + 1}-01`, value: 90 }),
    ).rejects.toMatchObject({ code: "date_in_future" });
    await expect(
      recordMeasurement(ctxFor(s.operator), ind.id, { period, value: 80 }),
    ).rejects.toMatchObject({ code: "comment_required" });
    const m = await recordMeasurement(ctxFor(s.operator), ind.id, { period, value: 92 });
    expect(m.status).toBe("WARNING");
    await expect(
      recordMeasurement(ctxFor(s.operator), ind.id, { period, value: 96 }),
    ).rejects.toMatchObject({ code: "reason_required" });
    await recordMeasurement(ctxFor(s.operator), ind.id, {
      period,
      value: 96,
      reason: "Dato corregido por despacho tardío anulado",
    });
    const detail = await getIndicator(ctxFor(s.sgi).db, ind.id);
    expect(detail?.measurements).toHaveLength(1);
    expect(detail?.measurements[0]).toMatchObject({ value: 96, status: "MET" });
    await expect(
      recordMeasurement(ctxFor(s.qa), ind.id, { period, value: 96, reason: "x y z" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await createComplaint(ctxFor(s.operator), {
      receivedAt: today(),
      channel: "PHONE",
      complainant: "Cliente uno",
      category: "QUALITY",
      description: "Queja para el indicador",
      sampleReceived: false,
    });
    expect(
      await computeIndicatorValue(ctxFor(s.sgi), "COMPLAINTS_RECEIVED", "MONTHLY", period),
    ).toBe(1);
    expect(
      await computeIndicatorValue(ctxFor(s.sgi), "CAPA_ON_TIME", "MONTHLY", period),
    ).toBeNull();
    const summary = await indicatorSummary(ctxFor(s.sgi).db);
    expect(summary).toMatchObject({ total: 1, met: 1 });
  });
});

describe("revisión por la dirección y revisión anual de producto", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("revisión: fotografía de datos, salidas obligatorias, firma y aprobación por la dirección", async () => {
    const review = await createReview(ctxFor(s.sgi), {
      title: "Revisión por la dirección anual",
      periodFrom: `${year()}-01-01`,
      periodTo: today(),
      meetingDate: today(),
      participants: "Gerencia, DT, QA",
    });
    expect(review.code).toMatch(/^RD-\d{4}-0001$/);
    let detail = await getReview(ctxFor(s.sgi).db, review.id);
    expect(detail?.snapshot?.deviations.total).toBe(0);
    await expect(submitReview(ctxFor(s.sgi), review.id, PASSWORD)).rejects.toMatchObject({
      code: "review_incomplete",
    });
    const inputs = Object.fromEntries(
      [
        "previousActions",
        "contextChanges",
        "customerFeedback",
        "objectivesPerformance",
        "processPerformance",
        "nonconformities",
      ].map((k) => [k, `Análisis de ${k}`]),
    );
    const outputs = {
      conclusions: "SGI adecuado y eficaz",
      improvementDecisions: "Digitalizar registros",
      systemChanges: "Ninguno",
      resourceNeeds: "Un analista",
    };
    await saveReview(ctxFor(s.sgi), review.id, { inputs, outputs: { ...outputs, hack: "x" } });
    const action = await addAction(
      ctxFor(s.sgi),
      { reviewId: review.id },
      { description: "Contratar un analista de QA", responsibleId: s.sgi.id, dueDate: inDays(60) },
    );
    await expect(
      completeAction(ctxFor(s.sgi), action.id, "Contratado el analista"),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await submitReview(ctxFor(s.sgi), review.id, PASSWORD);
    await expect(
      decideReview(ctxFor(s.director), review.id, { decision: "return", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await decideReview(ctxFor(s.director), review.id, { decision: "approve", password: PASSWORD });
    detail = await getReview(ctxFor(s.sgi).db, review.id);
    expect(detail?.status).toBe("APPROVED");
    expect(Object.keys(detail!.outputs)).not.toContain("hack");
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "APPROVED"]);
    await completeAction(ctxFor(s.sgi), action.id, "Contratado el analista");
    const other = await createReview(ctxFor(s.sgi), {
      title: "Revisión extraordinaria",
      periodFrom: `${year()}-01-01`,
      periodTo: today(),
      meetingDate: today(),
      participants: "Gerencia",
    });
    await cancelReview(ctxFor(s.sgi), other.id, "Se integra en la revisión anual");
  });

  it("RAP: datos del producto en el año, secciones, firma y aprobación de QA distinto", async () => {
    const product = await prisma.product.create({
      data: { organizationId: s.org.id, code: "PT-1", name: "Paracetamol" },
    });
    const rap = await createProductReview(ctxFor(s.qa), { productId: product.id, year: year() });
    expect(rap.code).toMatch(/^RAP-\d{4}-0001$/);
    await expect(
      createProductReview(ctxFor(s.qa), { productId: product.id, year: year() }),
    ).rejects.toMatchObject({ code: "apqr_exists" });
    await expect(
      createProductReview(ctxFor(s.qa), { productId: product.id, year: year() + 1 }),
    ).rejects.toMatchObject({ code: "invalid_date" });
    await expect(
      createProductReview(ctxFor(s.operator), { productId: product.id, year: year() - 1 }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(submitProductReview(ctxFor(s.qa), rap.id, PASSWORD)).rejects.toMatchObject({
      code: "review_incomplete",
    });
    await saveProductReview(ctxFor(s.qa), rap.id, {
      batchesSummary: "Sin lotes en el año",
      qualityResults: "Sin OOS",
      deviations: "Ninguna",
      complaintsReturnsRecalls: "Sin quejas",
      conclusion: "Proceso bajo control",
    });
    await submitProductReview(ctxFor(s.qa), rap.id, PASSWORD);
    await expect(
      decideProductReview(ctxFor(s.qa), rap.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "segregation_of_duties" });
    await decideProductReview(ctxFor(s.qa2), rap.id, { decision: "approve", password: PASSWORD });
    const detail = await getProductReview(ctxFor(s.qa).db, rap.id);
    expect(detail?.status).toBe("APPROVED");
    expect(detail?.snapshot?.lots.received).toBe(0);
  });
});

describe("aislamiento entre empresas (fase 7)", () => {
  it("riesgos, indicadores y revisiones no se cruzan", async () => {
    const a = await setup();
    const b = await setup();
    const risk = await createRisk(ctxFor(a.riskMgr), {
      title: "Riesgo A",
      processId: a.process.id,
      category: "GDP",
      hazard: "Fallo de cadena de frío",
      effect: "Producto degradado",
      treatment: "MITIGATE",
      ownerId: a.riskMgr.id,
      rationale: "Evaluación inicial",
      severity: 3,
      probability: 2,
      detectability: 2,
    });
    await expect(getRisk(ctxFor(b.riskMgr).db, risk.id)).resolves.toBeNull();
    await expect(
      createRisk(ctxFor(b.riskMgr), {
        title: "Cruzado",
        processId: a.process.id,
        category: "GDP",
        hazard: "Proceso ajeno",
        effect: "Ninguno aplicable",
        treatment: "MITIGATE",
        ownerId: b.riskMgr.id,
        rationale: "Prueba de aislamiento",
        severity: 1,
        probability: 1,
        detectability: 1,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      addAction(
        ctxFor(b.riskMgr),
        { riskId: risk.id },
        { description: "Acción cruzada", responsibleId: b.riskMgr.id, dueDate: inDays(5) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const ind = await createIndicator(ctxFor(a.sgi), {
      code: "IND-A",
      name: "Indicador A",
      processId: a.process.id,
      standards: [],
      unit: "%",
      formula: "a / b",
      frequency: "ANNUAL",
      direction: "HIGHER_BETTER",
      target: 90,
      ownerId: a.sgi.id,
      source: "MANUAL",
    });
    await expect(
      recordMeasurement(ctxFor(b.sgi), ind.id, { period: String(year()), value: 1 }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createIndicator(ctxFor(b.sgi), {
        code: "IND-B",
        name: "Indicador B",
        processId: b.process.id,
        standards: [],
        unit: "%",
        formula: "a / b",
        frequency: "ANNUAL",
        direction: "HIGHER_BETTER",
        target: 90,
        ownerId: a.sgi.id,
        source: "MANUAL",
      }),
    ).rejects.toMatchObject({ code: "invalid_user" });
    const policy = await createPolicyDraft(ctxFor(a.sgi), {
      title: "Política A",
      content: "Contenido suficientemente largo de la política A",
    });
    await expect(approvePolicy(ctxFor(b.director), policy.id, PASSWORD)).rejects.toMatchObject({
      code: "not_found",
    });
    const product = await prisma.product.create({
      data: { organizationId: a.org.id, code: "PT-A", name: "Producto A" },
    });
    await expect(
      createProductReview(ctxFor(b.qa), { productId: product.id, year: year() }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
