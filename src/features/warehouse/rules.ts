/** Reglas puras de BPADT (sin acceso a datos): se usan en el servidor y se prueban aisladas. */

export type Limits = {
  tempMin: number | null;
  tempMax: number | null;
  humidityMin: number | null;
  humidityMax: number | null;
};

/** Una lectura está fuera de rango si algún valor medido sale de los límites definidos del área. */
export function isOutOfRange(limits: Limits, temperature: number | null, humidity: number | null) {
  const out = (v: number | null, min: number | null, max: number | null) =>
    v !== null && ((min !== null && v < min) || (max !== null && v > max));
  return (
    out(temperature, limits.tempMin, limits.tempMax) ||
    out(humidity, limits.humidityMin, limits.humidityMax)
  );
}

export type CsvRow = {
  line: number;
  local: string;
  temperature: number | null;
  humidity: number | null;
};
export type CsvResult = { rows: CsvRow[]; errors: number[] };

const DATE_HEADERS = [
  "fecha",
  "fecha y hora",
  "fecha_hora",
  "date",
  "datetime",
  "timestamp",
  "data",
  "hora",
];
const TEMP_HEADERS = [
  "temperatura",
  "temperature",
  "temp",
  "t",
  "°c",
  "temperatura (°c)",
  "temperature (°c)",
];
const HUM_HEADERS = [
  "humedad",
  "humidity",
  "hr",
  "rh",
  "%hr",
  "humedad (%)",
  "humidity (%)",
  "umidade",
];

/** Normaliza fechas habituales de dataloggers a "AAAA-MM-DDTHH:mm[:ss]" (hora local). */
export function normalizeLocalDateTime(raw: string): string | null {
  const v = raw.trim().replace(/"/g, "");
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m)
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]!.padStart(2, "0")}:${m[5]}${m[6] ? `:${m[6]}` : ""}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m)
    return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}T${m[4]!.padStart(2, "0")}:${m[5]}${m[6] ? `:${m[6]}` : ""}`;
  return null;
}

const toNumber = (raw: string | undefined) => {
  if (raw === undefined) return null;
  const v = raw.trim().replace(/"/g, "");
  if (v === "") return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
};

/**
 * Lee el CSV de un datalogger (separador "," o ";"). Columnas por nombre: fecha/hora, temperatura y,
 * opcionalmente, humedad. Devuelve filas válidas y los números de línea con errores.
 */
export function parseDataloggerCsv(text: string): CsvResult {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const headerIndex = lines.findIndex((l) => l.trim() !== "");
  if (headerIndex < 0) return { rows: [], errors: [1] };
  const sep =
    (lines[headerIndex]!.match(/;/g)?.length ?? 0) > (lines[headerIndex]!.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";
  const headers = lines[headerIndex]!.split(sep).map((h) =>
    h.trim().replace(/"/g, "").toLowerCase(),
  );
  const di = headers.findIndex((h) => DATE_HEADERS.includes(h));
  const ti = headers.findIndex((h) => TEMP_HEADERS.includes(h));
  const hi = headers.findIndex((h) => HUM_HEADERS.includes(h));
  if (di < 0 || (ti < 0 && hi < 0)) return { rows: [], errors: [headerIndex + 1] };
  const rows: CsvRow[] = [];
  const errors: number[] = [];
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const raw = lines[i]!;
    if (raw.trim() === "") continue;
    // Con separador ";" los decimales pueden venir con coma.
    const cells = raw.split(sep);
    const local = normalizeLocalDateTime(cells[di] ?? "");
    const temperature = ti >= 0 ? toNumber(cells[ti]) : null;
    const humidity = hi >= 0 ? toNumber(cells[hi]) : null;
    if (
      !local ||
      Number.isNaN(temperature) ||
      Number.isNaN(humidity) ||
      (temperature === null && humidity === null)
    ) {
      errors.push(i + 1);
      continue;
    }
    rows.push({ line: i + 1, local, temperature, humidity });
  }
  return { rows, errors };
}

export type FefoCandidate = { id: string; productId: string; expiryDate: Date };

/**
 * FEFO (First Expired, First Out): devuelve, para el lote elegido, un lote liberado del mismo producto que
 * vence antes y no se está despachando. Si existe, despachar el elegido exige una justificación.
 */
export function fefoEarlierLot(
  chosen: FefoCandidate,
  available: FefoCandidate[],
  inShipment: Set<string>,
) {
  return (
    available
      .filter(
        (l) =>
          l.productId === chosen.productId &&
          l.id !== chosen.id &&
          !inShipment.has(l.id) &&
          l.expiryDate < chosen.expiryDate,
      )
      .sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime())[0] ?? null
  );
}

/** Cantidades y porcentaje recuperado de un retiro. */
export function recallRecovery(lines: { quantityShipped: number; quantityRecovered: number }[]) {
  const shipped = lines.reduce((s, l) => s + l.quantityShipped, 0);
  const recovered = lines.reduce((s, l) => s + l.quantityRecovered, 0);
  return {
    shipped,
    recovered,
    percent: shipped > 0 ? Math.round((recovered / shipped) * 1000) / 10 : 0,
  };
}
