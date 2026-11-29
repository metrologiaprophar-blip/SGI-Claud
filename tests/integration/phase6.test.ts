import { beforeAll, describe, expect, it } from "vitest";
import {
  addChecklistItem,
  addFinding,
  auditDashboard,
  cancelAudit,
  closeAudit,
  createAudit,
  getAudit,
  issueReport,
  recordChecklistResult,
  startAudit,
} from "@/features/audits/service";
import {
  createPartner,
  evaluatePartner,
  getPartner,
  partnerAlerts,
  suspendPartner,
  updatePartner,
} from "@/features/partners/service";
import {
  cancelComplaint,
  closeComplaint,
  countComplaintInbox,
  createComplaint,
  getComplaint,
  reportComplaintToAuthority,
  saveComplaintInvestigation,
  submitComplaint,
  triageComplaint,
} from "@/features/complaints/service";
import {
  assignCourse,
  completeSession,
  createCourse,
  getCourse,
  scheduleSession,
  trainingMatrix,
  unassignCourse,
} from "@/features/training/service";
import { createCapa } from "@/features/capa/service";
import { todayInZone } from "@/lib/dates";
import { createOrg, createUser, ctxFor, PASSWORD, prisma } from "./helpers";

const today = () => todayInZone("America/Guayaquil");
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function setup() {
  const org = await createOrg("F6");
  const process = await prisma.process.create({
    data: { organizationId: org.id, code: "GC", name: "Gestión de calidad" },
  });
  const auditor = await createUser(org.id, "auditor", "USUARIO", { permissions: ["AUDIT_MANAGE"] });
  const qa = await createUser(org.id, "qa", "USUARIO", { permissions: ["QA_APPROVE"] });
  const qa2 = await createUser(org.id, "qa2", "USUARIO", { permissions: ["QA_APPROVE"] });
  const buyer = await createUser(org.id, "compras", "USUARIO", {
    permissions: ["SUPPLIER_MANAGE"],
  });
  const trainer = await createUser(org.id, "rrhh", "USUARIO", { permissions: ["TRAINING_MANAGE"] });
  const operator = await createUser(org.id, "operario");
  const operator2 = await createUser(org.id, "operario2");
  return { org, process, auditor, qa, qa2, buyer, trainer, operator, operator2 };
}
type S = Awaited<ReturnType<typeof setup>>;

const capaFor = (s: S, source: "AUDIT" | "COMPLAINT", ref: string) =>
  createCapa(ctxFor(s.qa), {
    title: `CAPA ${ref}`,
    source,
    sourceReference: ref,
    problemStatement: "Problema detectado que requiere acción correctiva",
    type: "CORRECTIVE",
    ownerId: s.qa.id,
    effectivenessCriteria: "Sin recurrencia en 6 meses",
    targetDate: inDays(30),
  });

describe("auditorías y autoinspecciones", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("plan: alta con plantilla, validaciones por tipo y permiso", async () => {
    const base = {
      title: "Autoinspección BPADT",
      scope: "Bodega y distribución",
      standards: ["BPADT"],
      plannedDate: today(),
      leadAuditorId: s.auditor.id,
    };
    await expect(
      createAudit(ctxFor(s.operator), { ...base, type: "INTERNAL" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      createAudit(ctxFor(s.auditor), { ...base, type: "INTERNAL", standards: [] }),
    ).rejects.toMatchObject({ code: "standards_required" });
    await expect(
      createAudit(ctxFor(s.auditor), { ...base, type: "SUPPLIER" }),
    ).rejects.toMatchObject({ code: "partner_required" });
    await expect(
      createAudit(ctxFor(s.auditor), { ...base, type: "AUTHORITY" }),
    ).rejects.toMatchObject({ code: "authority_required" });
    const audit = await createAudit(ctxFor(s.auditor), {
      ...base,
      type: "INTERNAL",
      template: "BPADT",
      processId: s.process.id,
    });
    expect(audit.code).toMatch(/^AUD-\d{4}-0001$/);
    const detail = await getAudit(ctxFor(s.auditor).db, audit.id);
    expect(detail?.checklist.length).toBeGreaterThan(5);
    expect(detail?.standards).toEqual(["BPADT"]);
  });

  it("ejecución, informe firmado por el líder y cierre por QA con CAPA por hallazgo", async () => {
    const audit = await createAudit(ctxFor(s.auditor), {
      type: "INTERNAL",
      title: "Autoinspección GMP",
      scope: "Producción",
      standards: ["GMP"],
      plannedDate: today(),
      leadAuditorId: s.auditor.id,
    });
    await addChecklistItem(ctxFor(s.auditor), audit.id, {
      section: "Documentación",
      requirement: "Registros de lote completos",
      reference: "GMP 4",
    });
    await addChecklistItem(ctxFor(s.auditor), audit.id, {
      section: "Personal",
      requirement: "Capacitación vigente del personal",
      reference: "GMP 2",
    });
    const items = await prisma.auditChecklistItem.findMany({
      where: { auditId: audit.id },
      orderBy: { position: "asc" },
    });
    await expect(
      recordChecklistResult(ctxFor(s.auditor), items[0]!.id, { result: "COMPLIANT" }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await startAudit(ctxFor(s.auditor), audit.id);
    await recordChecklistResult(ctxFor(s.auditor), items[0]!.id, { result: "COMPLIANT" });
    await expect(
      recordChecklistResult(ctxFor(s.auditor), items[1]!.id, { result: "NON_COMPLIANT" }),
    ).rejects.toMatchObject({ code: "evidence_required" });
    await expect(
      issueReport(ctxFor(s.auditor), audit.id, {
        performedAt: today(),
        conclusion: "Conclusión de la auditoría",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "checklist_incomplete" });
    await recordChecklistResult(ctxFor(s.auditor), items[1]!.id, {
      result: "NON_COMPLIANT",
      notes: "2 operarios sin BPM vigente",
    });
    const f1 = await addFinding(ctxFor(s.auditor), audit.id, {
      type: "MAJOR",
      requirement: "GMP 2",
      description: "Personal sin capacitación vigente en BPM",
      evidence: "Matriz de capacitación",
    });
    await addFinding(ctxFor(s.auditor), audit.id, {
      type: "OBSERVATION",
      description: "Mejorar el orden de los registros",
    });
    expect(f1.code).toBe(`${audit.code}-H01`);
    await expect(
      issueReport(ctxFor(s.qa), audit.id, {
        performedAt: today(),
        conclusion: "Conclusión de la auditoría",
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await issueReport(ctxFor(s.auditor), audit.id, {
      performedAt: today(),
      conclusion: "Sistema implementado con una no conformidad mayor",
      password: PASSWORD,
    });
    let detail = await getAudit(ctxFor(s.qa).db, audit.id);
    expect(detail?.status).toBe("REPORTED");
    expect(detail?.score).toBe(50);
    await expect(closeAudit(ctxFor(s.qa), audit.id, { password: PASSWORD })).rejects.toMatchObject({
      code: "capa_required",
    });
    await capaFor(s, "AUDIT", f1.code);
    await closeAudit(ctxFor(s.qa), audit.id, { password: PASSWORD });
    detail = await getAudit(ctxFor(s.qa).db, audit.id);
    expect(detail?.status).toBe("CLOSED");
    expect(detail?.findings[0]?.capas).toHaveLength(1);
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "APPROVED"]);
  });

  it("segregación: el auditor líder no cierra su auditoría; anulación con motivo", async () => {
    const lead = await createUser(s.org.id, "lider", "USUARIO", {
      permissions: ["AUDIT_MANAGE", "QA_APPROVE"],
    });
    const audit = await createAudit(ctxFor(lead), {
      type: "CERTIFICATION",
      title: "Auditoría ISO 9001",
      scope: "Sistema de gestión de calidad",
      standards: ["ISO9001"],
      plannedDate: today(),
      leadAuditorId: lead.id,
    });
    await startAudit(ctxFor(lead), audit.id);
    await issueReport(ctxFor(lead), audit.id, {
      performedAt: today(),
      conclusion: "Sin hallazgos relevantes",
      password: PASSWORD,
    });
    await expect(closeAudit(ctxFor(lead), audit.id, { password: PASSWORD })).rejects.toMatchObject({
      code: "segregation_of_duties",
    });
    const other = await createAudit(ctxFor(s.auditor), {
      type: "INTERNAL",
      title: "Autoinspección",
      scope: "Laboratorio",
      standards: ["GMP"],
      plannedDate: inDays(10),
      leadAuditorId: s.auditor.id,
    });
    await expect(cancelAudit(ctxFor(s.auditor), other.id, "")).rejects.toMatchObject({
      code: "reason_required",
    });
    await cancelAudit(ctxFor(s.auditor), other.id, "Reprogramada al siguiente año");
    const dash = await auditDashboard(ctxFor(s.auditor), new Date().getUTCFullYear());
    expect(dash.closed).toBeGreaterThanOrEqual(1);
  });
});

describe("proveedores y clientes", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("alta, evaluación ponderada firmada, suspensión y auditoría al proveedor", async () => {
    const p = await createPartner(ctxFor(s.buyer), {
      type: "SUPPLIER",
      name: "Proveedor de API",
      category: "Principio activo",
      taxId: "1790000000001",
      critical: true,
      licenseExpiry: inDays(20),
    });
    expect(p.code).toMatch(/^PRV-\d{4}-0001$/);
    expect(p.status).toBe("PENDING");
    await expect(
      createPartner(ctxFor(s.buyer), {
        type: "SUPPLIER",
        name: "Duplicado",
        taxId: "1790000000001",
        critical: false,
      }),
    ).rejects.toMatchObject({ code: "partner_duplicate" });
    await expect(
      createPartner(ctxFor(s.qa), { type: "CUSTOMER", name: "Cliente", critical: false }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      updatePartner(
        ctxFor(s.buyer),
        p.id,
        { name: "Proveedor de API", critical: true, email: "malo" },
        "Corrección",
      ),
    ).rejects.toMatchObject({ code: "invalid_email" });
    const criteria = [
      { key: "quality" as const, weight: 50, score: 60 },
      { key: "delivery" as const, weight: 50, score: 70 },
    ];
    await expect(
      evaluatePartner(ctxFor(s.buyer), p.id, {
        evaluatedAt: today(),
        criteria,
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      evaluatePartner(ctxFor(s.qa), p.id, { evaluatedAt: today(), criteria, password: PASSWORD }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await evaluatePartner(ctxFor(s.qa), p.id, {
      evaluatedAt: today(),
      criteria,
      comments: "Plan de mejora en calidad",
      password: PASSWORD,
    });
    let detail = await getPartner(ctxFor(s.qa).db, p.id);
    expect(detail).toMatchObject({ status: "CONDITIONAL", lastScore: 65 });
    expect(detail?.nextEvaluationDue).toBeTruthy();
    await evaluatePartner(ctxFor(s.qa), p.id, {
      evaluatedAt: today(),
      criteria: [{ key: "quality", weight: 1, score: 95 }],
      password: PASSWORD,
    });
    detail = await getPartner(ctxFor(s.qa).db, p.id);
    expect(detail?.status).toBe("APPROVED");
    expect(detail?.evaluations).toHaveLength(2);
    const alerts = await partnerAlerts(ctxFor(s.qa).db, 30);
    expect(alerts.licensesDue.map((x) => x.id)).toContain(p.id);
    await createAudit(ctxFor(s.auditor), {
      type: "SUPPLIER",
      title: "Auditoría al proveedor de API",
      scope: "BPM del fabricante",
      standards: ["GMP"],
      plannedDate: inDays(15),
      leadAuditorId: s.auditor.id,
      partnerId: p.id,
    });
    await suspendPartner(ctxFor(s.qa), p.id, {
      reason: "Lote rechazado por impurezas",
      password: PASSWORD,
    });
    detail = await getPartner(ctxFor(s.qa).db, p.id);
    expect(detail?.status).toBe("SUSPENDED");
    expect(detail?.audits).toHaveLength(1);
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["APPROVED", "APPROVED", "REJECTED"]);
  });
});

describe("quejas de producto", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("recepción → clasificación → investigación → envío firmado → cierre por QA con CAPA", async () => {
    const c = await createComplaint(ctxFor(s.operator), {
      receivedAt: today(),
      channel: "PHONE",
      complainant: "Farmacia Uno",
      category: "QUALITY",
      description: "Tabletas partidas dentro del blíster",
      lotNumber: "l-123",
      sampleReceived: true,
    });
    expect(c.code).toMatch(/^QJA-\d{4}-0001$/);
    expect(c.lotNumber).toBe("L-123");
    await expect(
      triageComplaint(ctxFor(s.operator), c.id, {
        classification: "MAJOR",
        investigatorId: s.operator.id,
        dueDate: inDays(15),
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await countComplaintInbox(ctxFor(s.qa))).toBe(1);
    await triageComplaint(ctxFor(s.qa), c.id, {
      classification: "MAJOR",
      investigatorId: s.operator.id,
      dueDate: inDays(15),
    });
    await expect(submitComplaint(ctxFor(s.operator), c.id, PASSWORD)).rejects.toMatchObject({
      code: "investigation_incomplete",
    });
    await expect(
      saveComplaintInvestigation(ctxFor(s.qa), c.id, {
        investigation: "Revisión de la muestra",
        justified: true,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await saveComplaintInvestigation(ctxFor(s.operator), c.id, {
      investigation: "Se revisó la muestra y el registro del lote L-123",
      rootCause: "Presión de compresión fuera de rango en un turno",
      justified: true,
      response: "Se reemplazó el producto y se implementan acciones correctivas",
    });
    await submitComplaint(ctxFor(s.operator), c.id, PASSWORD);
    await expect(
      closeComplaint(ctxFor(s.qa), c.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "capa_required" });
    await capaFor(s, "COMPLAINT", c.code);
    await expect(
      closeComplaint(ctxFor(s.qa), c.id, { decision: "return", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "comment_required" });
    await closeComplaint(ctxFor(s.qa), c.id, {
      decision: "approve",
      comment: "Respuesta adecuada",
      password: PASSWORD,
    });
    const detail = await getComplaint(ctxFor(s.qa).db, c.id);
    expect(detail?.status).toBe("CLOSED");
    expect(detail?.capas).toHaveLength(1);
    expect(detail?.signatures.map((x) => x.meaning)).toEqual(["AUTHORED", "APPROVED"]);
  });

  it("evento adverso exige notificación a la autoridad; segregación y anulación", async () => {
    const c = await createComplaint(ctxFor(s.operator), {
      receivedAt: today(),
      channel: "EMAIL",
      complainant: "Paciente",
      category: "ADVERSE_EVENT",
      description: "Reacción alérgica tras la administración",
      sampleReceived: false,
    });
    await triageComplaint(ctxFor(s.qa), c.id, {
      classification: "MINOR",
      investigatorId: s.qa.id,
      dueDate: inDays(5),
    });
    await saveComplaintInvestigation(ctxFor(s.qa), c.id, {
      investigation: "Evento esperado descrito en el prospecto",
      justified: false,
      response: "Se informó al paciente y al médico",
    });
    await submitComplaint(ctxFor(s.qa), c.id, PASSWORD);
    await expect(
      closeComplaint(ctxFor(s.qa), c.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "segregation_of_duties" });
    await expect(
      closeComplaint(ctxFor(s.qa2), c.id, { decision: "approve", password: PASSWORD }),
    ).rejects.toMatchObject({ code: "authority_not_notified" });
    await reportComplaintToAuthority(ctxFor(s.qa2), c.id);
    await closeComplaint(ctxFor(s.qa2), c.id, { decision: "approve", password: PASSWORD });
    const dup = await createComplaint(ctxFor(s.operator), {
      receivedAt: today(),
      channel: "PHONE",
      complainant: "Farmacia Uno",
      category: "OTHER",
      description: "Queja registrada por duplicado",
      sampleReceived: false,
    });
    await cancelComplaint(ctxFor(s.qa), dup.id, "Duplicada de otra queja");
    await expect(
      createComplaint(ctxFor(s.operator), {
        receivedAt: inDays(3),
        channel: "PHONE",
        complainant: "X cliente",
        category: "OTHER",
        description: "Fecha futura no permitida",
        sampleReceived: false,
      }),
    ).rejects.toMatchObject({ code: "date_in_future" });
  });
});

describe("capacitación", () => {
  let s: S;
  beforeAll(async () => {
    s = await setup();
  });

  it("curso, matriz, sesión con nota mínima firmada y estado vigente", async () => {
    const course = await createCourse(ctxFor(s.trainer), {
      code: "bpm-01",
      title: "Buenas Prácticas de Manufactura",
      type: "GMP",
      validityMonths: 12,
      passScore: 80,
    });
    await expect(
      createCourse(ctxFor(s.trainer), { code: "BPM-01", title: "Duplicado", type: "GMP" }),
    ).rejects.toMatchObject({ code: "course_code_taken" });
    await expect(
      createCourse(ctxFor(s.operator), { code: "X-1", title: "Sin permiso", type: "GMP" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const res = await assignCourse(ctxFor(s.trainer), course.id, {
      userIds: [s.operator.id, s.operator2.id],
      dueDate: inDays(30),
    });
    expect(res).toEqual({ added: 2, skipped: 0 });
    expect(
      (await assignCourse(ctxFor(s.trainer), course.id, { userIds: [s.operator.id] })).skipped,
    ).toBe(1);
    let matrix = await trainingMatrix(ctxFor(s.trainer).db);
    expect(matrix.compliance).toBe(0);
    expect(matrix.counts.pending).toBe(2);
    await expect(
      scheduleSession(ctxFor(s.trainer), {
        courseId: course.id,
        plannedDate: today(),
        durationHours: 2,
      }),
    ).rejects.toMatchObject({ code: "trainer_required" });
    const session = await scheduleSession(ctxFor(s.trainer), {
      courseId: course.id,
      plannedDate: today(),
      trainerId: s.trainer.id,
      durationHours: 2,
      location: "Sala 1",
    });
    expect(session.code).toMatch(/^CAP-\d{4}-0001$/);
    await expect(
      completeSession(ctxFor(s.trainer), session.id, {
        heldAt: today(),
        attendances: [{ userId: s.operator.id, attended: true, score: null }],
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "score_required" });
    await completeSession(ctxFor(s.trainer), session.id, {
      heldAt: today(),
      attendances: [
        { userId: s.operator.id, attended: true, score: 90 },
        { userId: s.operator2.id, attended: true, score: 70 },
      ],
      password: PASSWORD,
    });
    matrix = await trainingMatrix(ctxFor(s.trainer).db);
    expect(matrix.compliance).toBe(50);
    expect(matrix.cells.get(`${s.operator.id}:${course.id}`)?.status).toBe("CURRENT");
    expect(matrix.cells.get(`${s.operator2.id}:${course.id}`)?.status).toBe("PENDING");
    const detail = await getCourse(ctxFor(s.trainer).db, course.id);
    const req = detail!.requirements.find((r) => r.userId === s.operator2.id)!;
    await unassignCourse(ctxFor(s.trainer), req.id, "Cambio de puesto");
    matrix = await trainingMatrix(ctxFor(s.trainer).db);
    expect(matrix.compliance).toBe(100);
    await expect(
      completeSession(ctxFor(s.trainer), session.id, {
        heldAt: today(),
        attendances: [{ userId: s.operator.id, attended: true, score: 90 }],
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});

describe("aislamiento entre empresas (fase 6)", () => {
  it("no se accede ni se referencian registros de otra empresa", async () => {
    const a = await setup();
    const b = await setup();
    const partner = await createPartner(ctxFor(a.buyer), {
      type: "SUPPLIER",
      name: "Proveedor A",
      critical: false,
    });
    const course = await createCourse(ctxFor(a.trainer), {
      code: "C-A",
      title: "Curso de A",
      type: "SOP",
    });
    const complaint = await createComplaint(ctxFor(a.operator), {
      receivedAt: today(),
      channel: "PHONE",
      complainant: "Cliente A",
      category: "OTHER",
      description: "Queja de la empresa A",
      sampleReceived: false,
    });
    await expect(getPartner(ctxFor(b.qa).db, partner.id)).resolves.toBeNull();
    await expect(getComplaint(ctxFor(b.qa).db, complaint.id)).resolves.toBeNull();
    await expect(
      createAudit(ctxFor(b.auditor), {
        type: "SUPPLIER",
        title: "Cruzada",
        scope: "Proveedor ajeno",
        standards: ["GMP"],
        plannedDate: today(),
        leadAuditorId: b.auditor.id,
        partnerId: partner.id,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createAudit(ctxFor(b.auditor), {
        type: "INTERNAL",
        title: "Cruzada",
        scope: "Líder ajeno",
        standards: ["GMP"],
        plannedDate: today(),
        leadAuditorId: a.auditor.id,
      }),
    ).rejects.toMatchObject({ code: "invalid_user" });
    await expect(
      assignCourse(ctxFor(b.trainer), course.id, { userIds: [b.operator.id] }),
    ).rejects.toMatchObject({ code: "not_found" });
    const own = await createCourse(ctxFor(b.trainer), {
      code: "C-B",
      title: "Curso de B",
      type: "SOP",
    });
    await expect(
      assignCourse(ctxFor(b.trainer), own.id, { userIds: [a.operator.id] }),
    ).rejects.toMatchObject({ code: "invalid_user" });
    await expect(
      triageComplaint(ctxFor(b.qa), complaint.id, {
        classification: "MINOR",
        investigatorId: b.qa.id,
        dueDate: inDays(3),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await trainingMatrix(ctxFor(b.trainer).db)).courses).toHaveLength(0);
  });
});
