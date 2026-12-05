import type { IncidentType, InjurySeverity, OhsRiskLevel } from "@prisma/client";

export function validScale(n: number) {
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

/** Significancia de un aspecto ambiental: frecuencia × severidad (1–25); significativo si ≥ 12 o con requisito legal. */
export function aspectSignificance(frequency: number, severity: number, legalRequirement: boolean) {
  const score = frequency * severity;
  return { score, significant: score >= 12 || legalRequirement };
}

/**
 * Nivel de riesgo de SST (probabilidad × severidad, 1–25):
 * ≤ 2 trivial · ≤ 4 tolerable · ≤ 9 moderado · ≤ 16 importante · > 16 intolerable.
 */
export function ohsRisk(
  probability: number,
  severity: number,
): { score: number; level: OhsRiskLevel } {
  const score = probability * severity;
  const level: OhsRiskLevel =
    score <= 2
      ? "TRIVIAL"
      : score <= 4
        ? "TOLERABLE"
        : score <= 9
          ? "MODERATE"
          : score <= 16
            ? "IMPORTANT"
            : "INTOLERABLE";
  return { score, level };
}

/** Plazo para notificar al IESS un accidente de trabajo o enfermedad profesional (Resolución C.D. 513). */
export const AUTHORITY_REPORT_DAYS = 10;

/** Accidentes con lesión que requiere atención médica o más, y enfermedades profesionales, se notifican al IESS. */
export function requiresAuthorityReport(type: IncidentType, severity: InjurySeverity) {
  if (type === "OCCUPATIONAL_DISEASE") return true;
  return (
    type === "ACCIDENT" &&
    (severity === "MEDICAL_TREATMENT" || severity === "LOST_TIME" || severity === "FATAL")
  );
}

/** Accidentes con baja o mortales y enfermedades profesionales exigen una CAPA antes del cierre. */
export function requiresCapa(type: IncidentType, severity: InjurySeverity) {
  return type === "OCCUPATIONAL_DISEASE" || severity === "LOST_TIME" || severity === "FATAL";
}
