import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { HazardForm } from "@/components/hse/hazard-form";
import { StatusBadge } from "@/components/quality/status-badge";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { SimpleTable } from "@/components/ui/simple-table";
import { listHazards } from "@/features/hse/ohs";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("hazards") };
}

export default async function HazardsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const th = await getTranslations("hse.hazard");
  const [rows, canManage, options] = await Promise.all([
    listHazards(ctx.db),
    hasPermission(ctx, "OHS_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const f = (k: string) => th(`fields.${k}`);
  const process = (id: string) => options.processes.find((p) => p.id === id)?.label ?? "—";
  return (
    <>
      <PageHeader
        title={t("nav.tools.hazards")}
        subtitle={t("nav.toolDescriptions.hazards")}
        actions={
          canManage ? (
            <ModalButton label={th("new")} title={th("new")}>
              <HazardForm processes={options.processes} users={options.users} />
            </ModalButton>
          ) : null
        }
      />
      <p className="mb-4 text-sm text-slate-600">{th("criteria")}</p>
      <SimpleTable
        testId="hazards-table"
        empty={th("empty")}
        headers={[
          f("code"),
          f("process"),
          f("activity"),
          f("hazard"),
          f("risk"),
          "P×S",
          f("level"),
          f("controlType"),
          f("residualLevel"),
          "",
        ]}
        rows={rows.map((h) => ({
          key: h.id,
          cells: [
            <span key="c" className="font-mono font-semibold">
              {h.code}
            </span>,
            process(h.processId),
            h.activity,
            <span key="h">
              {h.hazard}
              <span className="block text-xs text-slate-500">{th(`type.${h.hazardType}`)}</span>
            </span>,
            h.risk,
            `${h.probability}×${h.severity} = ${h.score}`,
            <StatusBadge key="l" value={h.level} label={th(`level.${h.level}`)} />,
            h.controlType ? th(`control.${h.controlType}`) : "—",
            h.residualLevel ? (
              <StatusBadge key="r" value={h.residualLevel} label={th(`level.${h.residualLevel}`)} />
            ) : (
              "—"
            ),
            canManage ? (
              <ModalButton
                key="e"
                label={th("edit")}
                title={`${th("edit")} · ${h.code}`}
                size="sm"
                variant="ghost"
              >
                <HazardForm hazard={h} processes={options.processes} users={options.users} />
              </ModalButton>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
