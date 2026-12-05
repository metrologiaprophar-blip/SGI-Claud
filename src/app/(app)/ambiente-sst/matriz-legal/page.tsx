import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { LegalForm } from "@/components/hse/legal-form";
import { StatusBadge } from "@/components/quality/status-badge";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { SimpleTable } from "@/components/ui/simple-table";
import { listLegalRequirements } from "@/features/hse/environment";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("legalRequirements") };
}

export default async function LegalPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tl = await getTranslations("hse.legal");
  const format = await getFormatter();
  const [rows, env, ohs, options] = await Promise.all([
    listLegalRequirements(ctx.db),
    hasPermission(ctx, "ENV_MANAGE"),
    hasPermission(ctx, "OHS_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const f = (k: string) => tl(`fields.${k}`);
  const now = new Date();
  return (
    <>
      <PageHeader
        title={t("nav.tools.legalRequirements")}
        subtitle={t("nav.toolDescriptions.legalRequirements")}
        actions={
          env || ohs ? (
            <ModalButton label={tl("new")} title={tl("new")}>
              <LegalForm processes={options.processes} users={options.users} />
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="legal-table"
        empty={tl("empty")}
        headers={[
          f("code"),
          f("title"),
          f("issuer"),
          f("standards"),
          f("nextEvaluationDue"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/ambiente-sst/matriz-legal/${r.id}`} code={r.code} />,
            <span key="t">
              {r.title}
              {r.reference && <span className="block text-xs text-slate-500">{r.reference}</span>}
            </span>,
            r.issuer,
            r.standards.map((s) => t(`nav.standards.${s}`)).join(", "),
            r.nextEvaluationDue ? (
              <span
                key="d"
                className={r.nextEvaluationDue < now ? "font-semibold text-red-700" : undefined}
              >
                {format.dateTime(r.nextEvaluationDue, { dateStyle: "medium" })}
              </span>
            ) : (
              "—"
            ),
            <StatusBadge key="s" value={r.status} label={tl(`status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
