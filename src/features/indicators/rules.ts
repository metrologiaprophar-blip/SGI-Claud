import type { IndicatorDirection, IndicatorFrequency, MeasurementStatus } from "@prisma/client";

const PATTERNS: Record<IndicatorFrequency, RegExp> = {
  MONTHLY: /^(\d{4})-(0[1-9]|1[0-2])$/,
  QUARTERLY: /^(\d{4})-T([1-4])$/,
  SEMIANNUAL: /^(\d{4})-S([12])$/,
  ANNUAL: /^(\d{4})$/,
};
const MONTHS: Record<IndicatorFrequency, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12,
};

/** Periodo válido para la frecuencia: "2026-11", "2026-T4", "2026-S2" o "2026". */
export function isValidPeriod(frequency: IndicatorFrequency, period: string) {
  return PATTERNS[frequency].test(period);
}

/** Primer y último día ("AAAA-MM-DD") del periodo. */
export function periodBounds(frequency: IndicatorFrequency, period: string) {
  const m = PATTERNS[frequency].exec(period);
  if (!m) throw new Error("invalid_period");
  const year = Number(m[1]);
  const index = m[2] ? Number(m[2]) : 1;
  const span = MONTHS[frequency];
  const startMonth = (index - 1) * span + 1;
  const endMonth = startMonth + span - 1;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return { from: `${year}-${pad(startMonth)}-01`, to: `${year}-${pad(endMonth)}-${pad(lastDay)}` };
}

/** Periodo que contiene la fecha "AAAA-MM-DD". */
export function periodOf(frequency: IndicatorFrequency, day: string) {
  const year = day.slice(0, 4);
  const month = Number(day.slice(5, 7));
  switch (frequency) {
    case "MONTHLY":
      return day.slice(0, 7);
    case "QUARTERLY":
      return `${year}-T${Math.ceil(month / 3)}`;
    case "SEMIANNUAL":
      return `${year}-S${month <= 6 ? 1 : 2}`;
    case "ANNUAL":
      return year;
  }
}

/** Periodos del año para la frecuencia (para el tablero anual). */
export function periodsOfYear(frequency: IndicatorFrequency, year: number) {
  const n = 12 / MONTHS[frequency];
  return Array.from({ length: n }, (_, i) =>
    frequency === "MONTHLY"
      ? `${year}-${String(i + 1).padStart(2, "0")}`
      : frequency === "QUARTERLY"
        ? `${year}-T${i + 1}`
        : frequency === "SEMIANNUAL"
          ? `${year}-S${i + 1}`
          : String(year),
  );
}

/**
 * Estado de una medición frente a la meta y al umbral de alerta:
 * "mayor es mejor": ≥ meta cumple; ≥ alerta en alerta; si no, no cumple ("menor es mejor", al revés).
 */
export function measurementStatus(
  value: number,
  target: number,
  warning: number | null,
  direction: IndicatorDirection,
): MeasurementStatus {
  const better = (a: number, b: number) => (direction === "HIGHER_BETTER" ? a >= b : a <= b);
  if (better(value, target)) return "MET";
  if (warning !== null && better(value, warning)) return "WARNING";
  return "NOT_MET";
}

/** El umbral de alerta debe estar entre la meta y el lado "peor". */
export function validWarning(
  target: number,
  warning: number | null,
  direction: IndicatorDirection,
) {
  if (warning === null) return true;
  return direction === "HIGHER_BETTER" ? warning <= target : warning >= target;
}
