import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { IndicatorForm } from "@/components/sgi/indicator-form";
import { sgiOptions } from "@/components/sgi/options";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { SimpleTable } from "@/components/ui/simple-table";
import { listIndicators } from "@/features/indicators/service";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("indicators") };
}

/** Indicadores y objetivos del SGI con su última medición. */
export default async function IndicatorsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const ti = await getTranslations("sgi.indicator");
  const format = await getFormatter();
  const [rows, canManage, options] = await Promise.all([
    listIndicators(ctx.db),
    hasPermission(ctx, "SGI_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const f = (k: string) => ti(`fields.${k}`);
  const comparator = (d: string) => (d === "HIGHER_BETTER" ? "≥" : "≤");
  return (
    <>
      <PageHeader
        title={t("nav.tools.indicators")}
        subtitle={t("nav.toolDescriptions.indicators")}
        actions={
          canManage ? (
            <ModalButton label={ti("new")} title={ti("new")}>
              <IndicatorForm processes={options.processes} users={options.users} />
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="indicators-table"
        empty={ti("empty")}
        headers={[
          f("code"),
          f("name"),
          f("frequency"),
          f("target"),
          f("lastPeriod"),
          f("lastValue"),
          f("status"),
        ]}
        rows={rows.map((i) => ({
          key: i.id,
          cells: [
            <CodeLink key="c" href={`/sgi/indicadores/${i.id}`} code={i.code} />,
            <span key="n">
              {i.name}
              {i.source !== "MANUAL" && (
                <Badge tone="brand" className="ml-2">
                  {ti("auto")}
                </Badge>
              )}
              {!i.active && <Badge className="ml-2">{ti("inactive")}</Badge>}
            </span>,
            ti(`frequency.${i.frequency}`),
            `${comparator(i.direction)} ${i.target} ${i.unit}`,
            i.last?.period ?? "—",
            i.last ? `${format.number(i.last.value)} ${i.unit}` : "—",
            i.last ? (
              <StatusBadge key="s" value={i.last.status} label={ti(`status.${i.last.status}`)} />
            ) : (
              <Badge key="s">{ti("noData")}</Badge>
            ),
          ],
        }))}
      />
    </>
  );
}
