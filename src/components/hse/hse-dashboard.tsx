import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { hseDashboard } from "@/features/hse/ohs";
import type { TenantDb } from "@/server/db/tenant-client";

/** Panel del área Ambiente y SST. */
export async function HseDashboard({ db, userId }: { db: TenantDb; userId: string }) {
  const t = await getTranslations("hse.dashboard");
  const format = await getFormatter();
  const d = await hseDashboard(db, userId);
  const B = "/ambiente-sst";
  const cards = [
    {
      key: "significantAspects",
      value: d.significantAspects,
      tone: "warning" as const,
      href: `${B}/aspectos-impactos`,
    },
    {
      key: "nonCompliant",
      value: d.nonCompliant,
      tone: d.nonCompliant ? ("danger" as const) : ("success" as const),
      href: `${B}/matriz-legal`,
    },
    {
      key: "evaluationsDue",
      value: d.evaluationsDue,
      tone: d.evaluationsDue ? ("warning" as const) : ("success" as const),
      href: `${B}/matriz-legal`,
    },
    { key: "wasteStored", value: d.wasteStored, tone: "neutral" as const, href: `${B}/residuos` },
    {
      key: "intolerable",
      value: d.intolerable,
      tone: d.intolerable ? ("danger" as const) : ("success" as const),
      href: `${B}/iperc`,
    },
    {
      key: "openIncidents",
      value: d.openIncidents,
      tone: d.openIncidents ? ("warning" as const) : ("success" as const),
      href: `${B}/incidentes-accidentes`,
    },
    {
      key: "pendingPpe",
      value: d.pendingPpe,
      tone: d.pendingPpe ? ("warning" as const) : ("success" as const),
      href: `${B}/epp`,
    },
    {
      key: "openSuggestions",
      value: d.openSuggestions,
      tone: d.openSuggestions ? ("warning" as const) : ("success" as const),
      href: `${B}/consulta-participacion`,
    },
  ];
  return (
    <section className="mt-8 space-y-4" data-testid="hse-dashboard">
      <h2 className="text-lg font-semibold text-slate-900">{t("title")}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.key} href={c.href} className="group">
            <Card className="group-hover:border-brand-300 flex items-center justify-between p-5">
              <span className="text-sm font-medium text-slate-600">{t(c.key)}</span>
              <Badge tone={c.tone} className="text-base">
                {c.value}
              </Badge>
            </Card>
          </Link>
        ))}
      </div>
      {d.nextDrill && (
        <Card className="p-5 text-sm">
          <span className="font-semibold text-slate-900">{t("nextDrill")}:</span>{" "}
          <span className="font-mono">{d.nextDrill.code}</span> {d.nextDrill.scenario} ·{" "}
          {format.dateTime(d.nextDrill.plannedDate, { dateStyle: "medium" })}
        </Card>
      )}
    </section>
  );
}
