import { beforeAll, describe, expect, it } from "vitest";
import {
  createAspect,
  createLegalRequirement,
  createWaste,
  deliverWaste,
  evaluateLegalRequirement,
  getLegalRequirement,
  listAspects,
  updateAspect,
  wasteTotals,
} from "@/features/hse/environment";
import {
  acknowledgePpe,
  answerParticipation,
  assignIncident,
  closeIncident,
  createDrill,
  createHazard,
  createParticipation,
  createPpeItem,
  deliverPpe,
  getIncident,
  hseDashboard,
  listPpeDeliveries,
  recordDrill,
  reportIncident,
  reportIncidentToAuthority,
  submitIncidentInvestigation,
} from "@/features/hse/ohs";
import { createCapa } from "@/features/capa/service";
import { localDateTimeInZone, todayInZone } from "@/lib/dates";
import { createOrg, createUser, ctxFor, PASSWORD, prisma } from "./helpers";

const TZ = "America/Guayaquil";
const today = () => todayInZone(TZ);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function setup() {
  const org = await createOrg("F9");
  const process = await prisma.process.create({
    data: { organizationId: org.id, code: "SSA", name: "Seguridad, Salud y Ambiente" },
  });
  const env = await createUser(org.id, "ambiente", "USUARIO", { permissions: ["ENV_MANAGE"] });
  const sst = await createUser(org.id, "sst", "USUARIO", { permissions: ["OHS_MANAGE"] });
  const sst2 = await createUser(org.id, "sst2", "USUARIO", { permissions: ["OHS_MANAGE"] });
  const qa = await createUser(org.id, "qa", "USUARIO", { permissions: ["QA_APPROVE"] });
  const worker = await createUser(org.id, "operario");
  return { org, process, env, sst, sst2, qa, worker };
}
type S = Awaited<ReturnType<typeof setup>>;

describe("ambiente: aspectos, matriz legal y residuos", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("aspectos con significancia y reevaluación con motivo", async () => {
    const base = {
      processId: s.process.id,
      activity: "Limpieza de equipos",
      aspect: "Generación de efluentes",
      impact: "Contaminación del agua",
      condition: "NORMAL" as const,
      frequency: 4,
      severity: 3,
      legalRequirement: false,
      ownerId: s.env.id,
    };
    await expect(createAspect(ctxFor(s.sst), base)).rejects.toMatchObject({ code: "forbidden" });
    await expect(createAspect(ctxFor(s.env), { ...base, severity: 7 })).rejects.toMatchObject({
      code: "risk_score_invalid",
    });
    const a = await createAspect(ctxFor(s.env), base);
    expect(a).toMatchObject({ score: 12, significant: true });
    expect(a.code).toMatch(/^ASP-\d{4}-0001$/);
    await expect(
      updateAspect(ctxFor(s.env), a.id, { ...base, frequency: 2, active: true }, ""),
    ).rejects.toMatchObject({ code: "reason_required" });
    await updateAspect(
      ctxFor(s.env),
      a.id,
      { ...base, frequency: 2, active: true },
      "Planta de tratamiento instalada",
    );
    expect(await listAspects(ctxFor(s.env).db, { significant: true })).toHaveLength(0);
  });

  it("matriz legal: evaluación con evidencia, historial y próxima evaluación", async () => {
    const r = await createLegalRequirement(ctxFor(s.sst), {
      title: "Reglamento de SST",
      issuer: "Ministerio del Trabajo",
      requirement: "Comité paritario de seguridad conformado",
      standards: ["ISO45001"],
      responsibleId: s.sst.id,
    });
    await expect(
      evaluateLegalRequirement(ctxFor(s.sst), r.id, {
        evaluatedAt: today(),
        status: "PARTIAL",
        evidence: "Acta de conformación",
      }),
    ).rejects.toMatchObject({ code: "actions_required" });
    await evaluateLegalRequirement(ctxFor(s.sst), r.id, {
      evaluatedAt: today(),
      status: "PARTIAL",
      evidence: "Acta sin registro",
      actions: "Registrar el comité",
    });
    await evaluateLegalRequirement(ctxFor(s.env), r.id, {
      evaluatedAt: today(),
      status: "COMPLIANT",
      evidence: "Registro del comité aprobado",
    });
    const detail = await getLegalRequirement(ctxFor(s.sst).db, r.id);
    expect(detail?.status).toBe("COMPLIANT");
    expect(detail?.evaluations.map((e) => e.status)).toEqual(
      expect.arrayContaining(["PARTIAL", "COMPLIANT"]),
    );
    expect(detail?.nextEvaluationDue).toBeTruthy();
    await expect(
      prisma.legalEvaluation.update({
        where: { id: detail!.evaluations[0]!.id },
        data: { evidence: "x" },
      }),
    ).rejects.toThrow();
    await expect(
      createLegalRequirement(ctxFor(s.worker), {
        title: "X ley",
        issuer: "Y org",
        requirement: "Requisito Z",
        standards: [],
        responsibleId: s.sst.id,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("residuos: peligrosos exigen gestor calificado y manifiesto", async () => {
    const haz = await createWaste(ctxFor(s.env), {
      category: "PHARMACEUTICAL",
      description: "Medicamentos vencidos",
      source: "Bodega",
      quantity: 25,
      unit: "kg",
      generatedAt: today(),
    });
    await expect(
      deliverWaste(ctxFor(s.env), haz.id, { deliveredAt: today(), disposal: "INCINERATION" }),
    ).rejects.toMatchObject({ code: "manifest_required" });
    const manager = await prisma.partner.create({
      data: {
        organizationId: s.org.id,
        code: "SRV-1",
        name: "Gestor autorizado",
        type: "SERVICE",
        status: "PENDING",
        createdById: s.env.id,
      },
    });
    await expect(
      deliverWaste(ctxFor(s.env), haz.id, {
        deliveredAt: today(),
        disposal: "INCINERATION",
        managerId: manager.id,
        manifestNumber: "MU-001",
      }),
    ).rejects.toMatchObject({ code: "manager_not_qualified" });
    await prisma.partner.update({ where: { id: manager.id }, data: { status: "APPROVED" } });
    await deliverWaste(ctxFor(s.env), haz.id, {
      deliveredAt: today(),
      disposal: "INCINERATION",
      managerId: manager.id,
      manifestNumber: "MU-001",
    });
    const paper = await createWaste(ctxFor(s.env), {
      category: "RECYCLABLE",
      description: "Cartón",
      source: "Empaque",
      quantity: 40,
      unit: "kg",
      generatedAt: today(),
    });
    await deliverWaste(ctxFor(s.env), paper.id, { deliveredAt: today(), disposal: "RECYCLING" });
    const totals = await wasteTotals(
      ctxFor(s.env).db,
      new Date(Date.now() - 86_400_000 * 2),
      new Date(Date.now() + 86_400_000),
    );
    expect(totals.find((x) => x.category === "PHARMACEUTICAL")?.quantity).toBe(25);
    await expect(
      deliverWaste(ctxFor(s.env), paper.id, { deliveredAt: today(), disposal: "RECYCLING" }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});

describe("SST: IPERC, simulacros, EPP y participación", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("IPERC exige controles en riesgos importantes", async () => {
    const base = {
      processId: s.process.id,
      activity: "Manipulación de solventes",
      routine: true,
      hazardType: "CHEMICAL" as const,
      hazard: "Vapores orgánicos",
      risk: "Intoxicación por inhalación",
      probability: 4,
      severity: 4,
      ownerId: s.sst.id,
    };
    await expect(createHazard(ctxFor(s.sst), base)).rejects.toMatchObject({
      code: "controls_required",
    });
    const h = await createHazard(ctxFor(s.sst), {
      ...base,
      controlType: "ENGINEERING",
      proposedControls: "Campana de extracción localizada",
      residualProbability: 2,
      residualSeverity: 4,
    });
    expect(h).toMatchObject({ score: 16, level: "IMPORTANT", residualLevel: "MODERATE" });
  });

  it("simulacros: planificación y evaluación", async () => {
    const d = await createDrill(ctxFor(s.sst), {
      type: "EVACUATION",
      scenario: "Evacuación total por sismo",
      area: "Planta",
      plannedDate: today(),
      targetMinutes: 5,
      coordinatorId: s.sst.id,
    });
    await expect(
      recordDrill(ctxFor(s.sst), d.id, {
        executedAt: today(),
        participants: 80,
        responseMinutes: 7,
        result: "NEEDS_IMPROVEMENT",
        observations: "Salida B bloqueada",
      }),
    ).rejects.toMatchObject({ code: "actions_required" });
    const done = await recordDrill(ctxFor(s.sst), d.id, {
      executedAt: today(),
      participants: 80,
      responseMinutes: 7,
      result: "NEEDS_IMPROVEMENT",
      observations: "Salida B bloqueada",
      improvements: "Despejar la salida B",
    });
    expect(done.status).toBe("EXECUTED");
  });

  it("EPP: entrega y confirmación firmada por quien lo recibe", async () => {
    const item = await createPpeItem(ctxFor(s.sst), {
      code: "gua-1",
      name: "Guantes de nitrilo",
      category: "HANDS",
      replacementMonths: 1,
    });
    await deliverPpe(ctxFor(s.sst), {
      itemId: item.id,
      userIds: [s.worker.id],
      quantity: 2,
      size: "M",
      deliveredAt: today(),
    });
    const [delivery] = await listPpeDeliveries(ctxFor(s.sst).db, { userId: s.worker.id });
    expect(delivery?.replacementDue).toBeTruthy();
    await expect(acknowledgePpe(ctxFor(s.sst), delivery!.id, PASSWORD)).rejects.toMatchObject({
      code: "forbidden",
    });
    await acknowledgePpe(ctxFor(s.worker), delivery!.id, PASSWORD);
    await expect(acknowledgePpe(ctxFor(s.worker), delivery!.id, PASSWORD)).rejects.toMatchObject({
      code: "already_acknowledged",
    });
    expect((await hseDashboard(ctxFor(s.worker).db, s.worker.id)).pendingPpe).toBe(0);
  });

  it("participación: sugerencias de cualquier trabajador y respuesta de SST", async () => {
    await expect(
      createParticipation(ctxFor(s.worker), {
        type: "COMMITTEE_MEETING",
        title: "Comité",
        heldAt: today(),
        summary: "Reunión mensual",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const sug = await createParticipation(ctxFor(s.worker), {
      type: "SUGGESTION",
      title: "Antideslizante",
      heldAt: today(),
      summary: "Colocar antideslizante en la rampa",
    });
    expect(sug.status).toBe("OPEN");
    await answerParticipation(ctxFor(s.sst), sug.id, "Se colocará en la próxima semana");
    await expect(
      answerParticipation(ctxFor(s.sst), sug.id, "Otra respuesta"),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});

describe("incidentes y accidentes", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("accidente con baja: IESS y CAPA obligatorias; segregación en el cierre", async () => {
    const base = {
      type: "ACCIDENT" as const,
      occurredAt: localDateTimeInZone(TZ),
      location: "Bodega",
      processId: s.process.id,
      description: "Caída al mismo nivel por piso húmedo",
      affectedPerson: "Operario de bodega",
      severity: "LOST_TIME" as const,
    };
    await expect(reportIncident(ctxFor(s.worker), base)).rejects.toMatchObject({
      code: "lost_days_required",
    });
    await expect(
      reportIncident(ctxFor(s.worker), { ...base, lostDays: 3, occurredAt: `${inDays(2)}T10:00` }),
    ).rejects.toMatchObject({ code: "date_in_future" });
    const inc = await reportIncident(ctxFor(s.worker), {
      ...base,
      lostDays: 3,
      immediateActions: "Primeros auxilios y traslado",
    });
    expect(inc.code).toMatch(/^INC-\d{4}-0001$/);
    await expect(assignIncident(ctxFor(s.worker), inc.id, s.sst.id)).rejects.toMatchObject({
      code: "forbidden",
    });
    await assignIncident(ctxFor(s.sst2), inc.id, s.sst.id);
    await submitIncidentInvestigation(ctxFor(s.sst), inc.id, {
      immediateCauses: "Piso húmedo sin señalización",
      rootCause: "Procedimiento de limpieza sin señalización obligatoria",
      password: PASSWORD,
    });
    await expect(
      closeIncident(ctxFor(s.sst), inc.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "segregation_of_duties" });
    await expect(
      closeIncident(ctxFor(s.sst2), inc.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "authority_not_notified" });
    await reportIncidentToAuthority(ctxFor(s.sst2), inc.id, today());
    await expect(
      closeIncident(ctxFor(s.sst2), inc.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "capa_required" });
    await createCapa(ctxFor(s.qa), {
      title: "Señalización de pisos húmedos",
      source: "INCIDENT",
      sourceReference: inc.code,
      problemStatement: "Caída por piso húmedo sin señalizar",
      type: "CORRECTIVE",
      ownerId: s.sst.id,
      effectivenessCriteria: "Sin caídas en 6 meses",
      targetDate: inDays(30),
    });
    await closeIncident(ctxFor(s.sst2), inc.id, { decision: "approve", password: PASSWORD });
    const detail = await getIncident(ctxFor(s.sst).db, inc.id);
    expect(detail).toMatchObject({ status: "CLOSED", needsAuthorityReport: true, needsCapa: true });
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "APPROVED"]);
  });
});

describe("aislamiento entre empresas (fase 9)", () => {
  it("registros de ambiente y SST no se cruzan", async () => {
    const a = await setup();
    const b = await setup();
    await expect(
      createAspect(ctxFor(b.env), {
        processId: a.process.id,
        activity: "Actividad",
        aspect: "Aspecto",
        impact: "Impacto",
        condition: "NORMAL",
        frequency: 1,
        severity: 1,
        legalRequirement: false,
        ownerId: b.env.id,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const inc = await reportIncident(ctxFor(a.worker), {
      type: "NEAR_MISS",
      occurredAt: localDateTimeInZone(TZ),
      location: "Planta A",
      processId: a.process.id,
      description: "Casi accidente en planta A",
      severity: "NONE",
    });
    await expect(getIncident(ctxFor(b.sst).db, inc.id)).resolves.toBeNull();
    await expect(assignIncident(ctxFor(b.sst), inc.id, b.sst.id)).rejects.toMatchObject({
      code: "not_found",
    });
    const item = await createPpeItem(ctxFor(a.sst), {
      code: "EPP-A",
      name: "Casco",
      category: "HEAD",
    });
    await expect(
      deliverPpe(ctxFor(b.sst), {
        itemId: item.id,
        userIds: [b.worker.id],
        quantity: 1,
        deliveredAt: today(),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const own = await createPpeItem(ctxFor(b.sst), {
      code: "EPP-B",
      name: "Casco",
      category: "HEAD",
    });
    await expect(
      deliverPpe(ctxFor(b.sst), {
        itemId: own.id,
        userIds: [a.worker.id],
        quantity: 1,
        deliveredAt: today(),
      }),
    ).rejects.toMatchObject({ code: "invalid_user" });
  });
});
