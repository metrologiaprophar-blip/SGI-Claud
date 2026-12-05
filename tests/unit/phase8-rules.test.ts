import { describe, expect, it } from "vitest";
import { batchYield, checklistComplete, parseChecklist } from "@/features/batch-release/rules";
import { outOfSpec } from "@/features/lab-investigations/rules";
import { defaultActionLimit, emStatus } from "@/features/env-monitoring/rules";

describe("liberación de lotes", () => {
  it("rendimiento y lista", () => {
    expect(batchYield(1000, 985, 95, 102)).toEqual({ pct: 98.5, ok: true });
    expect(batchYield(1000, 930, 95, 102)).toEqual({ pct: 93, ok: false });
    expect(batchYield(1000, null, 95, 102)).toEqual({ pct: null, ok: null });
    const items = parseChecklist([
      { key: "ipcInSpec", result: "OK" },
      { key: "hack", result: "OK" },
    ]);
    expect(items).toHaveLength(9);
    expect(items.find((i) => i.key === "ipcInSpec")?.result).toBe("OK");
    expect(checklistComplete(items)).toBe(false);
    expect(checklistComplete(items.map((i) => ({ ...i, result: "NA" as const })))).toBe(true);
  });
});

describe("OOS y monitoreo ambiental", () => {
  it("fuera de especificación", () => {
    expect(outOfSpec(94.9, 95, 105)).toBe(true);
    expect(outOfSpec(95, 95, 105)).toBe(false);
    expect(outOfSpec(106, null, 105)).toBe(true);
    expect(outOfSpec(1, null, null)).toBe(false);
  });
  it("límites del Anexo 1 y estado", () => {
    expect(defaultActionLimit("SETTLE_PLATE", "B")).toBe(5);
    expect(defaultActionLimit("GLOVE_PRINT", "C")).toBeNull();
    expect(emStatus(1, null, 0)).toBe("ACTION");
    expect(emStatus(3, 2, 5)).toBe("ALERT");
    expect(emStatus(5, 2, 5)).toBe("ALERT");
    expect(emStatus(0, null, 0)).toBe("OK");
  });
});
