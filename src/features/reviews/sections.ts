/** Entradas de la revisión por la dirección (ISO 9001 9.3.2, ISO 14001/45001 9.3, ICH Q10 4.1). */
export const REVIEW_INPUTS = [
  "previousActions",
  "contextChanges",
  "customerFeedback",
  "objectivesPerformance",
  "processPerformance",
  "nonconformities",
  "monitoringResults",
  "auditResults",
  "supplierPerformance",
  "resourcesAdequacy",
  "risksOpportunities",
  "improvementOpportunities",
] as const;

/** Salidas obligatorias (ISO 9001 9.3.3). */
export const REVIEW_OUTPUTS = [
  "conclusions",
  "improvementDecisions",
  "systemChanges",
  "resourceNeeds",
] as const;

/** Secciones de la revisión anual de producto (RAP / PQR). */
export const APQR_SECTIONS = [
  "batchesSummary",
  "qualityResults",
  "deviations",
  "changes",
  "stability",
  "complaintsReturnsRecalls",
  "suppliers",
  "equipmentValidation",
  "previousActions",
  "conclusion",
  "recommendations",
] as const;

export type TextMap = Record<string, string>;

/** Toma solo las claves permitidas y recorta los textos. */
export function pickTexts(value: unknown, keys: readonly string[]): TextMap {
  const src = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const out: TextMap = {};
  for (const k of keys) {
    const v = typeof src[k] === "string" ? (src[k] as string).trim() : "";
    if (v) out[k] = v.slice(0, 8000);
  }
  return out;
}
