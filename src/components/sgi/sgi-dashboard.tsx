import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { indicatorSummary } from "@/features/indicators/service";
import { getPolicies } from "@/features/policy/service";
import { riskHeatmap } from "@/features/risks/service";
import type { TenantDb } from "@/server/db/tenant-client";

/** Panel del área SGI: indicadores, riesgos, política vigente y revisiones por aprobar. */
export async function SgiDashboard({ db }: { db: TenantDb }) {
  const t = await getTranslations("sgi");
  const [ind, risks, policies, pendingReviews] = await Promise.all([
    indicatorSummary(db),
    riskHeatmap(db),
    getPolicies(db),
    db.managementReview.count({ where: { status: "PENDING_APPROVAL" } }),
  ]);
  const cards = [
    {
      key: "indicatorsMet",
      value: `${ind.met} / ${ind.total}`,
      tone: "success" as const,
      href: "/sgi/indicadores",
    },
    {
      key: "indicatorsNotMet",
      value: ind.notMet + ind.warning,
      tone: ind.notMet ? ("danger" as const) : ("warning" as const),
      href: "/sgi/indicadores",
    },
    {
      key: "highRisks",
      value: risks.byLevel.HIGH,
      tone: risks.byLevel.HIGH ? ("danger" as const) : ("success" as const),
      href: "/sgi/riesgos",
    },
    {
      key: "pendingReviews",
      value: pendingReviews,
      tone: pendingReviews ? ("warning" as const) : ("neutral" as const),
      href: "/sgi/revision-direccion",
    },
  ];
  return (
    <section className="mt-8 space-y-4" data-testid="sgi-dashboard">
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
        <Card className="p-5">
          <h3 className="mb-2 font-semibold text-slate-900">{t("dashboard.policy")}</h3>
          {policies.current ? (
            <Link href="/sgi/politica" className="hover:text-brand-800 text-sm">
              <span className="font-semibold">{policies.current.title}</span> ·{" "}
              {t("policy.versionN", { n: policies.current.version })}
            </Link>
          ) : (
            <p className="text-sm text-slate-500">{t("policy.none")}</p>
          )}
        </Card>
        <Card className="p-5">
          <h3 className="mb-2 font-semibold text-slate-900">{t("dashboard.indicators")}</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {ind.list.slice(0, 8).map((i) => (
              <li key={i.id}>
                <Link
                  href={`/sgi/indicadores/${i.id}`}
                  className="hover:text-brand-800 flex items-center justify-between gap-3 py-1.5"
                >
                  <span className="truncate">
                    <span className="font-mono text-xs">{i.code}</span> {i.name}
                  </span>
                  {i.last ? (
                    <StatusBadge value={i.last.status} label={`${i.last.value} ${i.unit}`} />
                  ) : (
                    <Badge>{t("indicator.noData")}</Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </section>
  );
}
