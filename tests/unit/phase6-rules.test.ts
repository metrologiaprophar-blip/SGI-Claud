import { describe, expect, it } from "vitest";
import { checklistScore, findingNeedsCapa } from "@/features/audits/rules";
import { CHECKLIST_TEMPLATES } from "@/features/audits/checklists";
import { evaluationResult, weightedScore } from "@/features/partners/rules";
import { attendancePassed, trainingStatus } from "@/features/training/rules";

describe("reglas de auditorías", () => {
  it("puntuación sin contar 'no aplica'", () => {
    expect(
      checklistScore([
        { result: "COMPLIANT" },
        { result: "COMPLIANT" },
        { result: "NON_COMPLIANT" },
        { result: "NOT_APPLICABLE" },
        { result: null },
      ]),
    ).toBe(66.7);
    expect(checklistScore([{ result: "NOT_APPLICABLE" }])).toBeNull();
  });
  it("hallazgos que exigen CAPA", () => {
    expect(findingNeedsCapa("MAJOR")).toBe(true);
    expect(findingNeedsCapa("OBSERVATION")).toBe(false);
    expect(findingNeedsCapa("OPPORTUNITY")).toBe(false);
  });
  it("plantillas con requisitos", () => {
    expect(CHECKLIST_TEMPLATES.GMP.length).toBeGreaterThan(5);
    expect(CHECKLIST_TEMPLATES.BPADT.every((i) => i.requirement.length > 10)).toBe(true);
  });
});

describe("evaluación de proveedores", () => {
  it("media ponderada y resultado", () => {
    const s = weightedScore([
      { key: "quality", weight: 50, score: 90 },
      { key: "delivery", weight: 50, score: 70 },
    ]);
    expect(s).toBe(80);
    expect(evaluationResult(80)).toBe("APPROVED");
    expect(evaluationResult(79.9)).toBe("CONDITIONAL");
    expect(evaluationResult(59)).toBe("DISQUALIFIED");
    expect(weightedScore([{ key: "quality", weight: 10, score: 120 }])).toBeNull();
    expect(weightedScore([])).toBeNull();
  });
});

describe("capacitación", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  it("vigencia, vencimiento y pendientes", () => {
    expect(trainingStatus({ validityMonths: 12 }, new Date("2026-01-01"), null, now).status).toBe(
      "CURRENT",
    );
    expect(trainingStatus({ validityMonths: 4 }, new Date("2026-01-01"), null, now).status).toBe(
      "EXPIRED",
    );
    expect(trainingStatus({ validityMonths: 5 }, new Date("2026-01-10"), null, now).status).toBe(
      "EXPIRING",
    );
    expect(trainingStatus({ validityMonths: null }, new Date("2020-01-01"), null, now).status).toBe(
      "CURRENT",
    );
    expect(trainingStatus({ validityMonths: 12 }, null, new Date("2026-05-01"), now).status).toBe(
      "OVERDUE",
    );
    expect(trainingStatus({ validityMonths: 12 }, null, null, now).status).toBe("PENDING");
  });
  it("aprobación según asistencia y nota mínima", () => {
    expect(attendancePassed(true, null, null)).toBe(true);
    expect(attendancePassed(true, 79, 80)).toBe(false);
    expect(attendancePassed(true, 80, 80)).toBe(true);
    expect(attendancePassed(false, 100, 80)).toBe(false);
  });
});
