/** Ítems de la revisión del expediente de lote (claves; los textos están en los diccionarios). */
export const BATCH_CHECKLIST = [
  "batchRecordComplete",
  "materialsReleased",
  "equipmentQualified",
  "ipcInSpec",
  "qcResultsConform",
  "deviationsClosed",
  "changesApproved",
  "labelingReconciled",
  "environmentOk",
] as const;
export type ChecklistKey = (typeof BATCH_CHECKLIST)[number];
export type ChecklistAnswer = "OK" | "NOT_OK" | "NA";
export type ChecklistItem = {
  key: ChecklistKey;
  result: ChecklistAnswer | null;
  comment: string | null;
};

/** Normaliza la lista guardada (Json) al formato completo, en orden. */
export function parseChecklist(value: unknown): ChecklistItem[] {
  const list = Array.isArray(value) ? (value as Partial<ChecklistItem>[]) : [];
  return BATCH_CHECKLIST.map((key) => {
    const found = list.find((i) => i.key === key);
    const result =
      found?.result === "OK" || found?.result === "NOT_OK" || found?.result === "NA"
        ? found.result
        : null;
    return { key, result, comment: found?.comment?.toString().trim() || null };
  });
}

/** Rendimiento real / teórico × 100 (un decimal) y si está dentro de los límites. */
export function batchYield(theoretical: number, actual: number | null, min: number, max: number) {
  if (actual === null || !(theoretical > 0)) return { pct: null, ok: null };
  const pct = Math.round((actual / theoretical) * 1000) / 10;
  return { pct, ok: pct >= min && pct <= max };
}

/** La revisión está completa si todo ítem está respondido y ninguno es "no conforme". */
export function checklistComplete(items: ChecklistItem[]) {
  return items.every((i) => i.result === "OK" || i.result === "NA");
}
