import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { AspectForm } from "@/components/hse/aspect-form";
import { sgiOptions } from "@/components/sgi/options";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { SimpleTable } from "@/components/ui/simple-table";
import { listAspects } from "@/features/hse/environment";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("envAspects") };
}

export default async function AspectsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const ta = await getTranslations("hse.aspect");
  const [rows, canManage, options] = await Promise.all([
    listAspects(ctx.db),
    hasPermission(ctx, "ENV_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const f = (k: string) => ta(`fields.${k}`);
  const process = (id: string) => options.processes.find((p) => p.id === id)?.label ?? "—";
  return (
    <>
      <PageHeader
        title={t("nav.tools.envAspects")}
        subtitle={t("nav.toolDescriptions.envAspects")}
        actions={
          canManage ? (
            <ModalButton label={ta("new")} title={ta("new")}>
              <AspectForm processes={options.processes} users={options.users} />
            </ModalButton>
          ) : null
        }
      />
      <p className="mb-4 text-sm text-slate-600">{ta("criteria")}</p>
      <SimpleTable
        testId="aspects-table"
        empty={ta("empty")}
        headers={[
          f("code"),
          f("process"),
          f("activity"),
          f("aspect"),
          f("impact"),
          f("condition"),
          "F×S",
          f("significant"),
          "",
        ]}
        rows={rows.map((a) => ({
          key: a.id,
          cells: [
            <span key="c" className="font-mono font-semibold">
              {a.code}
            </span>,
            process(a.processId),
            a.activity,
            a.aspect,
            a.impact,
            ta(`condition.${a.condition}`),
            `${a.frequency}×${a.severity} = ${a.score}`,
            <Badge key="s" tone={a.significant ? "danger" : "success"}>
              {a.significant ? ta("yes") : ta("no")}
            </Badge>,
            canManage ? (
              <ModalButton
                key="e"
                label={ta("edit")}
                title={`${ta("edit")} · ${a.code}`}
                size="sm"
                variant="ghost"
              >
                <AspectForm aspect={a} processes={options.processes} users={options.users} />
              </ModalButton>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
