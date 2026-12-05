import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { PointForm, ResultForm } from "@/components/production/em-forms";
import { StatusBadge } from "@/components/quality/status-badge";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { SimpleTable } from "@/components/ui/simple-table";
import { listPoints } from "@/features/env-monitoring/service";
import { orgTimezone } from "@/features/quality/shared";
import { localDateTimeInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("envMonitoring") };
}

export default async function EnvMonitoringPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const te = await getTranslations("production.em");
  const format = await getFormatter();
  const [points, prod, qc, options, tz] = await Promise.all([
    listPoints(ctx.db),
    hasPermission(ctx, "PRODUCTION_MANAGE"),
    hasPermission(ctx, "QC_MANAGE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const now = localDateTimeInZone(tz);
  const f = (k: string) => te(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.envMonitoring")}
        subtitle={t("nav.toolDescriptions.envMonitoring")}
        actions={
          prod ? (
            <ModalButton label={te("newPoint")} title={te("newPoint")}>
              <PointForm processes={options.processes} />
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="em-points"
        empty={te("empty")}
        headers={[
          f("code"),
          f("name"),
          f("room"),
          f("grade"),
          f("testType"),
          f("limits"),
          f("lastResult"),
          "",
        ]}
        rows={points.map((p) => ({
          key: p.id,
          cells: [
            <CodeLink key="c" href={`/produccion/monitoreo-ambiental/${p.id}`} code={p.code} />,
            p.name,
            p.room,
            te(`grade.${p.grade}`),
            te(`test.${p.testType}`),
            `${p.alertLimit ?? "—"} / ${p.actionLimit} ${p.unit}`,
            p.last ? (
              <span key="l" className="flex flex-col items-start gap-0.5">
                <StatusBadge value={p.last.status} label={`${p.last.value} ${p.unit}`} />
                <span className="text-xs text-slate-500">
                  {format.dateTime(p.last.sampledAt, { dateStyle: "short", timeStyle: "short" })}
                </span>
              </span>
            ) : (
              "—"
            ),
            prod || qc ? (
              <ModalButton
                key="r"
                label={te("record")}
                title={`${te("record")} · ${p.code}`}
                size="sm"
                variant="outline"
              >
                <ResultForm point={p} now={now} />
              </ModalButton>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
