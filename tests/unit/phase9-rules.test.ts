import { describe, expect, it } from "vitest";
import {
  aspectSignificance,
  ohsRisk,
  requiresAuthorityReport,
  requiresCapa,
  validScale,
} from "@/features/hse/rules";

describe("ambiente y SST", () => {
  it("significancia de aspectos", () => {
    expect(aspectSignificance(3, 4, false)).toEqual({ score: 12, significant: true });
    expect(aspectSignificance(2, 3, false)).toEqual({ score: 6, significant: false });
    expect(aspectSignificance(1, 1, true).significant).toBe(true);
    expect(validScale(6)).toBe(false);
  });
  it("nivel de riesgo IPERC", () => {
    expect(ohsRisk(1, 2).level).toBe("TRIVIAL");
    expect(ohsRisk(2, 2).level).toBe("TOLERABLE");
    expect(ohsRisk(3, 3).level).toBe("MODERATE");
    expect(ohsRisk(4, 4)).toEqual({ score: 16, level: "IMPORTANT" });
    expect(ohsRisk(4, 5).level).toBe("INTOLERABLE");
  });
  it("notificación y CAPA de incidentes", () => {
    expect(requiresAuthorityReport("ACCIDENT", "FIRST_AID")).toBe(false);
    expect(requiresAuthorityReport("ACCIDENT", "LOST_TIME")).toBe(true);
    expect(requiresAuthorityReport("NEAR_MISS", "NONE")).toBe(false);
    expect(requiresAuthorityReport("OCCUPATIONAL_DISEASE", "NONE")).toBe(true);
    expect(requiresCapa("ACCIDENT", "MEDICAL_TREATMENT")).toBe(false);
    expect(requiresCapa("ACCIDENT", "FATAL")).toBe(true);
  });
});
