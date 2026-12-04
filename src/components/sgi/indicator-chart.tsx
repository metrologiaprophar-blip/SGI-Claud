type Point = { period: string; value: number; status: "MET" | "WARNING" | "NOT_MET" };
const FILL = {
  MET: "fill-emerald-500",
  WARNING: "fill-amber-500",
  NOT_MET: "fill-red-500",
} as const;

/** Barras por periodo con la línea de meta (SVG generado en el servidor). */
export function IndicatorChart({
  points,
  target,
  label,
}: {
  points: Point[];
  target: number;
  label: string;
}) {
  if (points.length === 0) return null;
  const W = 720;
  const H = 200;
  const pad = { l: 36, r: 8, t: 10, b: 24 };
  const max = Math.max(target, ...points.map((p) => p.value)) * 1.1 || 1;
  const min = Math.min(0, ...points.map((p) => p.value));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const slot = (W - pad.l - pad.r) / points.length;
  const bw = Math.min(40, slot * 0.6);
  return (
    <figure className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="h-auto w-full min-w-[480px]"
      >
        {points.map((p, i) => {
          const x = pad.l + i * slot + (slot - bw) / 2;
          return (
            <g key={p.period}>
              <rect
                x={x}
                y={y(p.value)}
                width={bw}
                height={Math.max(1, y(min) - y(p.value))}
                className={FILL[p.status]}
                rx={3}
              />
              <text
                x={x + bw / 2}
                y={y(p.value) - 3}
                textAnchor="middle"
                className="fill-slate-700 text-[10px]"
              >
                {p.value}
              </text>
              <text
                x={x + bw / 2}
                y={H - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[10px]"
              >
                {p.period}
              </text>
            </g>
          );
        })}
        <line
          x1={pad.l}
          x2={W - pad.r}
          y1={y(target)}
          y2={y(target)}
          className="stroke-brand-700"
          strokeDasharray="5 4"
        />
        <text
          x={pad.l - 4}
          y={y(target) + 3}
          textAnchor="end"
          className="fill-brand-800 text-[10px]"
        >
          {target}
        </text>
      </svg>
    </figure>
  );
}
