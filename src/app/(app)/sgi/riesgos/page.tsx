import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { RiskFields, ScoreFields } from "@/components/sgi/risk-fields";
import { RiskHeatmap } from "@/components/sgi/risk-heatmap";
import { sgiOptions } from "@/components/sgi/options";
import { Card, PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { createRiskAction } from "@/features/risks/actions";
import { listRisks, riskHeatmap } from "@/features/risks/service";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("risks") };
}

/** Registro de riesgos (ICH Q9): mapa de calor y lista ordenada por NPR. */
export default async function RisksPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tr = await getTranslations("sgi.risk");
  const [risks, heat, canManage, options] = await Promise.all([
    listRisks(ctx.db),
    riskHeatmap(ctx.db),
    hasPermission(ctx, "RISK_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const f = (k: string) => tr(`fields.${k}`);
  const process = (id: string) => options.processes.find((p) => p.id === id)?.label ?? "—";
  return (
    <>
      <PageHeader
        title={t("nav.tools.risks")}
        subtitle={t("nav.toolDescriptions.risks")}
        actions={
          canManage ? (
            <ModalButton label={tr("new")} title={tr("new")}>
              <ActionForm id="create-risk" action={createRiskAction} submitLabel={tr("new")}>
                <RiskFields users={options.users} processes={options.processes} prefix="rn" />
                <ScoreFields prefix="rn" />
                <Field id="rn-rationale" label={f("rationale")}>
                  <Textarea
                    id="rn-rationale"
                    name="rationale"
                    required
                    minLength={5}
                    maxLength={2000}
                    className="min-h-12"
                  />
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <div className="mb-6 grid gap-4 lg:grid-cols-[auto_1fr]">
        <Card className="p-5">
          <RiskHeatmap cells={heat.cells} />
        </Card>
        <Card className="p-5 text-sm text-slate-700">
          <h2 className="mb-2 font-semibold text-slate-900">{tr("criteria")}</h2>
          <p className="whitespace-pre-line">{tr("criteriaText")}</p>
        </Card>
      </div>
      <SimpleTable
        testId="risks-table"
        empty={tr("empty")}
        headers={[
          f("code"),
          f("title"),
          f("process"),
          f("category"),
          "S·P·D",
          f("rpn"),
          f("level"),
          f("status"),
        ]}
        rows={risks.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/sgi/riesgos/${r.id}`} code={r.code} />,
            r.title,
            process(r.processId),
            tr(`category.${r.category}`),
            `${r.severity}·${r.probability}·${r.detectability}`,
            <span key="n" className="font-semibold">
              {r.rpn}
            </span>,
            <StatusBadge key="l" value={r.level} label={tr(`level.${r.level}`)} />,
            <StatusBadge key="s" value={r.status} label={tr(`status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
