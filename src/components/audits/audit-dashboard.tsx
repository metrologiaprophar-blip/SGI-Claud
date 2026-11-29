import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { auditDashboard } from "@/features/audits/service";
import type { ServiceContext } from "@/server/context";

/** Panel del área Auditorías: avance del plan del año, atrasadas y hallazgos sin CAPA. */
export async function AuditDashboard({ ctx }: { ctx: ServiceContext }) {
  const year = new Date().getUTCFullYear();
  const d = await auditDashboard(ctx, year);
  const t = await getTranslations("audits");
  const format = await getFormatter();
  const kpis = [
    { key: "total", value: d.total, tone: "neutral" as const },
    { key: "closed", value: d.closed, tone: "success" as const },
    { key: "inProgress", value: d.inProgress, tone: "brand" as const },
    {
      key: "overdue",
      value: d.overdue.length,
      tone: d.overdue.length ? ("danger" as const) : ("success" as const),
    },
  ];
  return (
    <section className="mt-8 space-y-4" data-testid="audit-dashboard">
      <h2 className="text-lg font-semibold text-slate-900">{t("dashboard.title", { year })}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.key} className="flex items-center justify-between p-5">
            <span className="text-sm font-medium text-slate-600">{t(`dashboard.${k.key}`)}</span>
            <Badge tone={k.tone} className="text-base">
              {k.value}
            </Badge>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {d.overdue.length > 0 && (
          <Card className="p-5">
            <h3 className="mb-2 font-semibold text-slate-900">{t("dashboard.overdue")}</h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {d.overdue.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/auditorias/plan-anual/${a.id}`}
                    className="hover:text-brand-800 flex justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="text-brand-700 font-mono font-semibold">{a.code}</span>{" "}
                      {a.title}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {format.dateTime(a.plannedDate, { dateStyle: "medium" })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {d.findingsWithoutCapa.length > 0 && (
          <Card className="p-5" data-testid="findings-without-capa">
            <h3 className="mb-2 font-semibold text-slate-900">
              {t("dashboard.findingsWithoutCapa")}{" "}
              <Badge tone="danger">{d.findingsWithoutCapa.length}</Badge>
            </h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {d.findingsWithoutCapa.map((f) => (
                <li key={f.id}>
                  <Link
                    href={`/auditorias/plan-anual/${f.audit.id}`}
                    className="hover:text-brand-800 flex justify-between gap-3 py-2"
                  >
                    <span>
                      <span className="font-mono font-semibold">{f.code}</span> {f.description}
                    </span>
                    <Badge tone="warning">{t(`findingType.${f.type}`)}</Badge>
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
