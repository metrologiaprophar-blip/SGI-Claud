import type { PartnerStatus } from "@prisma/client";

/** Criterios de evaluación de proveedores (claves; sus nombres están en los diccionarios). */
export const EVALUATION_CRITERIA = [
  "quality",
  "delivery",
  "documentation",
  "service",
  "regulatory",
] as const;
export type CriterionKey = (typeof EVALUATION_CRITERIA)[number];
export type CriterionScore = { key: CriterionKey; weight: number; score: number };

export const DEFAULT_WEIGHTS: Record<CriterionKey, number> = {
  quality: 35,
  delivery: 20,
  documentation: 20,
  service: 10,
  regulatory: 15,
};

/** Media ponderada (0–100) con un decimal. Pesos > 0 y puntuaciones entre 0 y 100. */
export function weightedScore(criteria: CriterionScore[]) {
  const totalWeight = criteria.reduce((s, c) => s + c.weight, 0);
  if (criteria.length === 0 || totalWeight <= 0) return null;
  if (
    criteria.some((c) => c.weight < 0 || c.score < 0 || c.score > 100 || !Number.isFinite(c.score))
  )
    return null;
  return Math.round((criteria.reduce((s, c) => s + c.weight * c.score, 0) / totalWeight) * 10) / 10;
}

/** Resultado de la evaluación: ≥ 80 aprobado, ≥ 60 condicionado, < 60 descalificado. */
export function evaluationResult(score: number): PartnerStatus {
  return score >= 80 ? "APPROVED" : score >= 60 ? "CONDITIONAL" : "DISQUALIFIED";
}
