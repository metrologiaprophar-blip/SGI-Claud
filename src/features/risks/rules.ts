import type { RiskLevel } from "@prisma/client";

/** Escalas AMFE de 1 a 5 (severidad, probabilidad de ocurrencia, detectabilidad: 5 = difícil de detectar). */
export const SCALE = [1, 2, 3, 4, 5] as const;

export function validScore(n: number) {
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

/** Número de prioridad de riesgo: S × P × D (1–125). */
export function riskPriority(severity: number, probability: number, detectability: number) {
  return severity * probability * detectability;
}

/**
 * Nivel de riesgo (criterio documentado del SGI):
 * - ALTO si NPR ≥ 48, o si la severidad es 5 (daño grave al paciente) con probabilidad ≥ 3;
 * - MEDIO si NPR ≥ 18;
 * - BAJO en el resto.
 */
export function riskLevel(severity: number, probability: number, detectability: number): RiskLevel {
  const rpn = riskPriority(severity, probability, detectability);
  if (rpn >= 48 || (severity === 5 && probability >= 3)) return "HIGH";
  if (rpn >= 18) return "MEDIUM";
  return "LOW";
}
