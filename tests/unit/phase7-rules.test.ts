import { describe, expect, it } from "vitest";
import { riskLevel, riskPriority, validScore } from "@/features/risks/rules";
import {
  isValidPeriod,
  measurementStatus,
  periodBounds,
  periodOf,
  periodsOfYear,
  validWarning,
} from "@/features/indicators/rules";
import { pickTexts, REVIEW_OUTPUTS } from "@/features/reviews/sections";

describe("riesgos (ICH Q9 / AMFE)", () => {
  it("NPR y nivel", () => {
    expect(riskPriority(4, 3, 4)).toBe(48);
    expect(riskLevel(4, 3, 4)).toBe("HIGH");
    expect(riskLevel(5, 3, 1)).toBe("HIGH");
    expect(riskLevel(3, 3, 2)).toBe("MEDIUM");
    expect(riskLevel(2, 2, 2)).toBe("LOW");
    expect(validScore(0)).toBe(false);
    expect(validScore(3)).toBe(true);
    expect(validScore(2.5)).toBe(false);
  });
});

describe("indicadores", () => {
  it("periodos por frecuencia", () => {
    expect(isValidPeriod("MONTHLY", "2026-11")).toBe(true);
    expect(isValidPeriod("MONTHLY", "2026-13")).toBe(false);
    expect(isValidPeriod("QUARTERLY", "2026-T4")).toBe(true);
    expect(isValidPeriod("SEMIANNUAL", "2026-S3")).toBe(false);
    expect(periodBounds("MONTHLY", "2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodBounds("QUARTERLY", "2026-T4")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodBounds("SEMIANNUAL", "2026-S1")).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(periodBounds("ANNUAL", "2028")).toEqual({ from: "2028-01-01", to: "2028-12-31" });
    expect(periodOf("QUARTERLY", "2026-08-15")).toBe("2026-T3");
    expect(periodOf("SEMIANNUAL", "2026-06-30")).toBe("2026-S1");
    expect(periodsOfYear("QUARTERLY", 2026)).toEqual(["2026-T1", "2026-T2", "2026-T3", "2026-T4"]);
    expect(periodsOfYear("MONTHLY", 2026)).toHaveLength(12);
  });
  it("estado frente a meta y alerta", () => {
    expect(measurementStatus(95, 95, 90, "HIGHER_BETTER")).toBe("MET");
    expect(measurementStatus(92, 95, 90, "HIGHER_BETTER")).toBe("WARNING");
    expect(measurementStatus(80, 95, 90, "HIGHER_BETTER")).toBe("NOT_MET");
    expect(measurementStatus(2, 3, 5, "LOWER_BETTER")).toBe("MET");
    expect(measurementStatus(4, 3, 5, "LOWER_BETTER")).toBe("WARNING");
    expect(measurementStatus(6, 3, null, "LOWER_BETTER")).toBe("NOT_MET");
    expect(validWarning(95, 90, "HIGHER_BETTER")).toBe(true);
    expect(validWarning(95, 97, "HIGHER_BETTER")).toBe(false);
    expect(validWarning(3, 5, "LOWER_BETTER")).toBe(true);
  });
});

describe("secciones de revisión", () => {
  it("solo claves permitidas y textos recortados", () => {
    expect(
      pickTexts({ conclusions: "  Adecuado ", hack: "x", decisions: 3 }, REVIEW_OUTPUTS),
    ).toEqual({
      conclusions: "Adecuado",
    });
  });
});
