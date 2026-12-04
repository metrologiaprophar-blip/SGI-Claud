import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { IssueForm, PartyForm } from "@/components/sgi/context-forms";
import { sgiOptions } from "@/components/sgi/options";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/card";
import { SimpleTable } from "@/components/ui/simple-table";
import { getContext } from "@/features/context/service";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("context") };
}

const SWOT = ["STRENGTH", "WEAKNESS", "OPPORTUNITY", "THREAT"] as const;
const TONE = {
  STRENGTH: "border-emerald-200",
  WEAKNESS: "border-amber-200",
  OPPORTUNITY: "border-brand-200",
  THREAT: "border-red-200",
} as const;

type Props = { searchParams: Promise<{ ver?: string }> };

/** Contexto de la organización: análisis FODA (cuestiones internas y externas) y partes interesadas. */
export default async function ContextPage({ searchParams }: Props) {
  const { ver } = await searchParams;
  const all = ver === "todos";
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tc = await getTranslations("sgi.context");
  const [data, canManage, options] = await Promise.all([
    getContext(ctx.db, all),
    hasPermission(ctx, "SGI_MANAGE"),
    sgiOptions(ctx.db),
  ]);
  const processName = (id: string | null) => options.processes.find((p) => p.id === id)?.label;
  return (
    <>
      <PageHeader
        title={t("nav.tools.context")}
        subtitle={t("nav.toolDescriptions.context")}
        actions={
          <Link
            href={all ? "/sgi/contexto" : "/sgi/contexto?ver=todos"}
            className="text-brand-700 self-center text-sm font-medium hover:underline"
          >
            {all ? tc("showActive") : tc("showAll")}
          </Link>
        }
      />
      <h2 className="mb-3 text-base font-semibold text-slate-900">{tc("swotTitle")}</h2>
      <div className="mb-8 grid gap-4 md:grid-cols-2" data-testid="swot">
        {SWOT.map((type) => (
          <Card key={type} className={`border-t-4 p-5 ${TONE[type]}`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900">{tc(`swot.${type}`)}</h3>
              {canManage && (
                <ModalButton
                  label={tc("addIssue")}
                  title={tc(`swot.${type}`)}
                  size="sm"
                  variant="outline"
                >
                  <IssueForm processes={options.processes} defaultType={type} />
                </ModalButton>
              )}
            </div>
            <ul className="space-y-2 text-sm">
              {data.issues
                .filter((i) => i.type === type)
                .map((i) => (
                  <li key={i.id} className="rounded-lg bg-slate-50 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="whitespace-pre-line text-slate-900">{i.description}</p>
                      {canManage && (
                        <ModalButton
                          label={tc("edit")}
                          title={tc("edit")}
                          size="sm"
                          variant="ghost"
                        >
                          <IssueForm issue={i} processes={options.processes} />
                        </ModalButton>
                      )}
                    </div>
                    {i.impact && <p className="text-xs text-slate-600">{i.impact}</p>}
                    <p className="mt-1 flex flex-wrap gap-1 text-xs text-slate-500">
                      {processName(i.processId)}
                      {i.standards.map((s) => (
                        <Badge key={s}>{t(`nav.standards.${s}`)}</Badge>
                      ))}
                      {!i.active && <Badge tone="warning">{tc("inactive")}</Badge>}
                    </p>
                  </li>
                ))}
            </ul>
          </Card>
        ))}
      </div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{tc("partiesTitle")}</h2>
        {canManage && (
          <ModalButton label={tc("addParty")} title={tc("addParty")} size="sm">
            <PartyForm />
          </ModalButton>
        )}
      </div>
      <SimpleTable
        testId="parties-table"
        empty={tc("noParties")}
        headers={[
          tc("fields.name"),
          tc("fields.partyType"),
          tc("fields.needs"),
          tc("fields.response"),
          tc("fields.standards"),
          "",
        ]}
        rows={data.parties.map((p) => ({
          key: p.id,
          cells: [
            <span key="n" className="font-medium">
              {p.name}
              {!p.active && (
                <Badge tone="warning" className="ml-2">
                  {tc("inactive")}
                </Badge>
              )}
            </span>,
            tc(`partyType.${p.type}`),
            <span key="d" className="whitespace-pre-line">
              {p.needs}
              {p.expectations && (
                <span className="block text-xs text-slate-500">{p.expectations}</span>
              )}
            </span>,
            p.response ?? "—",
            p.standards.map((s) => t(`nav.standards.${s}`)).join(", "),
            canManage ? (
              <ModalButton key="e" label={tc("edit")} title={p.name} size="sm" variant="ghost">
                <PartyForm party={p} />
              </ModalButton>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
