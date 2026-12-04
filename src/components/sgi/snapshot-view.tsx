import { getFormatter, getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";

type Value = number | null | string[] | Record<string, unknown>[];
type Group = Record<string, Value>;

/**
 * Muestra la fotografía de datos de una revisión: grupos (desviaciones, CAPA…) con sus cifras. `ns` es el
 * espacio de nombres de los textos (sgi.review.snapshot o sgi.apqr.snapshot).
 */
export async function SnapshotView({
  snapshot,
  ns,
  groups,
}: {
  snapshot: Record<string, unknown>;
  ns: string;
  groups: string[];
}) {
  const t = await getTranslations(ns);
  const format = await getFormatter();
  const show = (v: Value) =>
    v === null
      ? "—"
      : typeof v === "number"
        ? format.number(v)
        : Array.isArray(v)
          ? v.length
            ? String(v.length)
            : "0"
          : String(v);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="snapshot">
      {groups.map((g) => {
        const value = snapshot[g];
        const entries: [string, Value][] =
          value && typeof value === "object" && !Array.isArray(value)
            ? Object.entries(value as Group)
            : [["value", (value ?? null) as Value]];
        return (
          <Card key={g} className="p-4">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">{t(`${g}.title`)}</h3>
            <dl className="space-y-1 text-sm">
              {entries.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-slate-600">{t(`${g}.${k}`)}</dt>
                  <dd className="font-semibold text-slate-900">{show(v)}</dd>
                </div>
              ))}
            </dl>
          </Card>
        );
      })}
    </div>
  );
}
