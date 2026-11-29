import { describe, expect, it } from "vitest";
import {
  fefoEarlierLot,
  isOutOfRange,
  normalizeLocalDateTime,
  parseDataloggerCsv,
  recallRecovery,
} from "@/features/warehouse/rules";
import { localDateTimeInZone, zonedDateTime } from "@/lib/dates";

const cold = { tempMin: 2, tempMax: 8, humidityMin: null, humidityMax: null };

describe("reglas BPADT", () => {
  it("fuera de rango por temperatura o humedad (límites inclusivos)", () => {
    expect(isOutOfRange(cold, 5, null)).toBe(false);
    expect(isOutOfRange(cold, 8, null)).toBe(false);
    expect(isOutOfRange(cold, 8.1, null)).toBe(true);
    expect(isOutOfRange(cold, 1.9, null)).toBe(true);
    expect(
      isOutOfRange({ tempMin: 15, tempMax: 25, humidityMin: null, humidityMax: 65 }, 20, 70),
    ).toBe(true);
  });

  it("lee CSV de datalogger con ';' y decimales con coma, y señala líneas inválidas", () => {
    const csv =
      "Fecha;Temperatura;Humedad\n28/11/2026 08:00;4,5;60\n28/11/2026 08:15;9,2;61\n\nfecha-mala;5;60\n2026-11-28 08:45;;\n";
    const r = parseDataloggerCsv(csv);
    expect(r.rows.map((x) => [x.local, x.temperature, x.humidity])).toEqual([
      ["2026-11-28T08:00", 4.5, 60],
      ["2026-11-28T08:15", 9.2, 61],
    ]);
    expect(r.errors).toEqual([5, 6]);
    expect(parseDataloggerCsv("a,b\n1,2").errors).toEqual([1]);
    expect(normalizeLocalDateTime("2026-11-28T8:05:30")).toBe("2026-11-28T08:05:30");
  });

  it("la hora local del datalogger se convierte con la zona de la empresa", () => {
    expect(zonedDateTime("2026-11-28T08:00", "America/Guayaquil").toISOString()).toBe(
      "2026-11-28T13:00:00.000Z",
    );
    expect(localDateTimeInZone("America/Guayaquil", new Date("2026-11-28T13:05:00Z"))).toBe(
      "2026-11-28T08:05",
    );
  });

  it("FEFO: detecta un lote liberado que vence antes", () => {
    const a = { id: "a", productId: "p", expiryDate: new Date("2027-06-01") };
    const b = { id: "b", productId: "p", expiryDate: new Date("2027-01-01") };
    const c = { id: "c", productId: "q", expiryDate: new Date("2026-12-01") };
    expect(fefoEarlierLot(a, [a, b, c], new Set())?.id).toBe("b");
    expect(fefoEarlierLot(a, [a, b, c], new Set(["b"]))).toBeNull();
    expect(fefoEarlierLot(b, [a, b, c], new Set())).toBeNull();
  });

  it("porcentaje recuperado de un retiro", () => {
    expect(
      recallRecovery([
        { quantityShipped: 100, quantityRecovered: 95 },
        { quantityShipped: 50, quantityRecovered: 50 },
      ]),
    ).toEqual({ shipped: 150, recovered: 145, percent: 96.7 });
    expect(recallRecovery([]).percent).toBe(0);
  });
});
