import type { ChecklistResult, FindingType } from "@prisma/client";

/** Puntuación de una lista de verificación: % de ítems conformes sobre los evaluados (sin "no aplica"). */
export function checklistScore(items: { result: ChecklistResult | null }[]) {
  const compliant = items.filter((i) => i.result === "COMPLIANT").length;
  const nonCompliant = items.filter((i) => i.result === "NON_COMPLIANT").length;
  const total = compliant + nonCompliant;
  return total === 0 ? null : Math.round((compliant / total) * 1000) / 10;
}

/** Los hallazgos de no conformidad (crítica, mayor, menor) exigen una CAPA antes de cerrar la auditoría. */
export function findingNeedsCapa(type: FindingType) {
  return type === "CRITICAL" || type === "MAJOR" || type === "MINOR";
}
