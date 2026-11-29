import { getFormatter } from "next-intl/server";

type Reading = { readAt: Date; temperature: number | null; outOfRange: boolean };

/**
 * Gráfico SVG de temperatura con la banda de límites del área. Sin JavaScript en el cliente: se dibuja en
 * el servidor. Los puntos fuera de rango se marcan en rojo.
 */
export async function TemperatureChart({
  readings,
  min,
  max,
  label,
}: {
  readings: Reading[];
  min: number | null;
  max: number | null;
  label: string;
}) {
  const points = readings.filter(
    (r): r is Reading & { temperature: number } => r.temperature !== null,
  );
  if (points.length < 2) return null;
  const format = await getFormatter();
  const W = 720;
  const H = 220;
  const pad = { l: 40, r: 12, t: 12, b: 28 };
  const values = points.map((p) => p.temperature);
  const lo = Math.min(...values, min ?? Infinity) - 1;
  const hi = Math.max(...values, max ?? -Infinity) + 1;
  const t0 = points[0]!.readAt.getTime();
  const t1 = points[points.length - 1]!.readAt.getTime();
  const x = (d: Date) => pad.l + ((d.getTime() - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = points
    .map((p, i) => `${i ? "L" : "M"}${x(p.readAt).toFixed(1)},${y(p.temperature).toFixed(1)}`)
    .join("");
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => Math.round(v * 10) / 10);
  const fmt = (d: Date) => format.dateTime(d, { dateStyle: "short", timeStyle: "short" });

  return (
    <figure className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="h-auto w-full min-w-[480px]"
      >
        {min !== null && max !== null && (
          <rect
            x={pad.l}
            y={y(max)}
            width={W - pad.l - pad.r}
            height={y(min) - y(max)}
            className="fill-emerald-50"
          />
        )}
        {[min, max].map((v, i) =>
          v === null ? null : (
            <line
              key={i}
              x1={pad.l}
              x2={W - pad.r}
              y1={y(v)}
              y2={y(v)}
              className="stroke-emerald-600"
              strokeDasharray="4 4"
            />
          ),
        )}
        {ticks.map((v) => (
          <text
            key={v}
            x={pad.l - 6}
            y={y(v) + 4}
            textAnchor="end"
            className="fill-slate-500 text-[10px]"
          >
            {v}
          </text>
        ))}
        <path d={path} fill="none" className="stroke-brand-600" strokeWidth={1.5} />
        {points
          .filter((p) => p.outOfRange)
          .map((p) => (
            <circle
              key={p.readAt.getTime()}
              cx={x(p.readAt)}
              cy={y(p.temperature)}
              r={3}
              className="fill-red-600"
            />
          ))}
        <text x={pad.l} y={H - 8} className="fill-slate-500 text-[10px]">
          {fmt(points[0]!.readAt)}
        </text>
        <text x={W - pad.r} y={H - 8} textAnchor="end" className="fill-slate-500 text-[10px]">
          {fmt(points[points.length - 1]!.readAt)}
        </text>
      </svg>
    </figure>
  );
}
