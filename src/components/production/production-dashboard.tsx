import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { recentExcursions } from "@/features/env-monitoring/service";
import { revalidationsDue } from "@/features/validations/service";
import type { TenantDb } from "@/server/db/tenant-client";

/** Panel del área Producción: lotes por revisar o liberar, OOS abiertos, revalidaciones y monitoreo ambiental. */
export async function ProductionDashboard({ db }: { db: TenantDb }) {
  const t = await getTranslations("production");
  const format = await getFormatter();
  const [inReview, pendingQa, openOos, revalidations, excursions] = await Promise.all([
    db.batchRecord.count({ where: { status: "IN_REVIEW" } }),
    db.batchRecord.count({ where: { status: "PENDING_QA" } }),
    db.labInvestigation.count({ where: { status: { not: "CLOSED" } } }),
    revalidationsDue(db, 60),
    recentExcursions(db, 30),
  ]);
  const cards = [
    {
      key: "batchesInReview",
      value: inReview,
      tone: "neutral" as const,
      href: "/produccion/liberacion-lotes",
    },
    {
      key: "batchesPendingQa",
      value: pendingQa,
      tone: pendingQa ? ("warning" as const) : ("success" as const),
      href: "/produccion/liberacion-lotes",
    },
    {
      key: "openOos",
      value: openOos,
      tone: openOos ? ("danger" as const) : ("success" as const),
      href: "/calidad/oos-oot",
    },
    {
      key: "emExcursions",
      value: excursions.length,
      tone: excursions.some((e) => e.status === "ACTION")
        ? ("danger" as const)
        : excursions.length
          ? ("warning" as const)
          : ("success" as const),
      href: "/produccion/monitoreo-ambiental",
    },
  ];
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  return (
    <section className="mt-8 space-y-4" data-testid="production-dashboard">
      <h2 className="text-lg font-semibold text-slate-900">{t("dashboard.title")}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.key} href={c.href} className="group">
            <Card className="group-hover:border-brand-300 flex items-center justify-between p-5">
              <span className="text-sm font-medium text-slate-600">{t(`dashboard.${c.key}`)}</span>
              <Badge tone={c.tone} className="text-base">
                {c.value}
              </Badge>
            </Card>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {revalidations.length > 0 && (
          <Card className="p-5">
            <h3 className="mb-2 font-semibold text-slate-900">{t("dashboard.revalidations")}</h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {revalidations.map((v) => (
                <li key={v.id}>
                  <Link
                    href={`/produccion/validaciones/${v.id}`}
                    className="hover:text-brand-800 flex justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="font-mono font-semibold">{v.code}</span> {v.title}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {date(v.revalidationDue)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {excursions.length > 0 && (
          <Card className="p-5">
            <h3 className="mb-2 font-semibold text-slate-900">{t("dashboard.emExcursions")}</h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {excursions.slice(0, 10).map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/produccion/monitoreo-ambiental/${r.point.id}`}
                    className="hover:text-brand-800 flex items-center justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="font-mono font-semibold">{r.point.code}</span> {r.point.room}{" "}
                      · {r.value}
                    </span>
                    <StatusBadge value={r.status} label={t(`em.status.${r.status}`)} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </section>
  );
}
