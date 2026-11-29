/** Texto de límites de un área: "2…8 °C · ≤65 %HR". */
export function limitsText(
  a: {
    tempMin: number | null;
    tempMax: number | null;
    humidityMin: number | null;
    humidityMax: number | null;
  },
  none: string,
) {
  const range = (min: number | null, max: number | null, unit: string) =>
    min === null && max === null
      ? null
      : min === null
        ? `≤${max} ${unit}`
        : max === null
          ? `≥${min} ${unit}`
          : `${min}…${max} ${unit}`;
  const parts = [
    range(a.tempMin, a.tempMax, "°C"),
    range(a.humidityMin, a.humidityMax, "%HR"),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : none;
}

export function readingText(r: { temperature: number | null; humidity: number | null }) {
  return [
    r.temperature !== null ? `${r.temperature} °C` : null,
    r.humidity !== null ? `${r.humidity} %HR` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
