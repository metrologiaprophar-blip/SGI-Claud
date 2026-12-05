import type { CleanroomGrade, EmResultStatus, EmTestType } from "@prisma/client";

/**
 * Límites de acción por defecto (máximos admitidos) según EU GMP Anexo 1 (2022), "en operación"; para grado D,
 * los de "en reposo". Grado A microbiológico: sin crecimiento (0). Editables por punto.
 */
export const DEFAULT_ACTION_LIMITS: Record<EmTestType, Partial<Record<CleanroomGrade, number>>> = {
  PARTICLES_05: { A: 3520, B: 352000, C: 3520000, D: 3520000 },
  PARTICLES_5: { A: 29, B: 2930, C: 29300, D: 29300 },
  ACTIVE_AIR: { A: 0, B: 10, C: 100, D: 200 },
  SETTLE_PLATE: { A: 0, B: 5, C: 50, D: 100 },
  CONTACT_PLATE: { A: 0, B: 5, C: 25, D: 50 },
  GLOVE_PRINT: { A: 0, B: 5 },
};

export const TEST_UNITS: Record<EmTestType, string> = {
  PARTICLES_05: "part/m³",
  PARTICLES_5: "part/m³",
  ACTIVE_AIR: "UFC/m³",
  SETTLE_PLATE: "UFC/4 h",
  CONTACT_PLATE: "UFC/placa",
  GLOVE_PRINT: "UFC/guante",
};

export function defaultActionLimit(test: EmTestType, grade: CleanroomGrade) {
  return DEFAULT_ACTION_LIMITS[test][grade] ?? null;
}

/** Acción si supera el límite de acción; alerta si supera el de alerta. */
export function emStatus(
  value: number,
  alertLimit: number | null,
  actionLimit: number,
): EmResultStatus {
  if (value > actionLimit) return "ACTION";
  if (alertLimit !== null && value > alertLimit) return "ALERT";
  return "OK";
}
