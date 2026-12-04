import { getTranslations } from "next-intl/server";
import { riskLevel } from "@/features/risks/rules";

const COLOR = {
  HIGH: "bg-red-100 text-red-900",
  MEDIUM: "bg-amber-100 text-amber-900",
  LOW: "bg-emerald-100 text-emerald-900",
} as const;

/** Mapa de calor severidad (filas) × probabilidad (columnas); color según el nivel con detectabilidad media (3). */
export async function RiskHeatmap({ cells }: { cells: Map<string, number> }) {
  const t = await getTranslations("sgi.risk");
  const levels = [5, 4, 3, 2, 1];
  return (
    <table className="text-center text-sm" data-testid="risk-heatmap" aria-label={t("heatmap")}>
      <caption className="mb-2 text-left text-sm font-semibold text-slate-900">
        {t("heatmap")}
      </caption>
      <thead>
        <tr>
          <th scope="col" className="px-2 py-1 text-xs text-slate-500">
            {t("fields.severity")} \ {t("fields.probability")}
          </th>
          {[1, 2, 3, 4, 5].map((p) => (
            <th key={p} scope="col" className="w-12 px-2 py-1 text-xs text-slate-500">
              {p}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {levels.map((s) => (
          <tr key={s}>
            <th scope="row" className="px-2 py-1 text-xs text-slate-500">
              {s}
            </th>
            {[1, 2, 3, 4, 5].map((p) => {
              const n = cells.get(`${s}:${p}`) ?? 0;
              return (
                <td
                  key={p}
                  className={`h-10 w-12 border border-white font-semibold ${COLOR[riskLevel(s, p, 3)]}`}
                >
                  {n || ""}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
