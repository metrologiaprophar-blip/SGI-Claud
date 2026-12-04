import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { approvePolicyAction, savePolicyDraftAction } from "@/features/policy/actions";
import { canManagePolicy, getPolicies } from "@/features/policy/service";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("policy") };
}

type PolicyDefaults = {
  title: string;
  content: string;
  objectives: string | null;
  changeSummary?: string | null;
};

async function PolicyFields({
  defaults,
  needsSummary,
  prefix,
}: {
  defaults?: PolicyDefaults;
  needsSummary: boolean;
  prefix: string;
}) {
  const t = await getTranslations("sgi.policy.fields");
  return (
    <>
      <Field id={`${prefix}-title`} label={t("title")}>
        <Input
          id={`${prefix}-title`}
          name="title"
          required
          minLength={3}
          maxLength={200}
          defaultValue={defaults?.title}
        />
      </Field>
      <Field id={`${prefix}-content`} label={t("content")}>
        <Textarea
          id={`${prefix}-content`}
          name="content"
          required
          minLength={30}
          maxLength={8000}
          defaultValue={defaults?.content}
          className="min-h-48"
        />
      </Field>
      <Field id={`${prefix}-objectives`} label={t("objectives")}>
        <Textarea
          id={`${prefix}-objectives`}
          name="objectives"
          maxLength={4000}
          defaultValue={defaults?.objectives ?? ""}
          className="min-h-20"
        />
      </Field>
      {needsSummary && (
        <Field id={`${prefix}-summary`} label={t("changeSummary")}>
          <Textarea
            id={`${prefix}-summary`}
            name="changeSummary"
            required
            minLength={3}
            maxLength={2000}
            defaultValue={defaults?.changeSummary ?? ""}
            className="min-h-12"
          />
        </Field>
      )}
    </>
  );
}

/** Política del SGI: versión vigente, borrador en revisión (aprobación de la dirección) e histórico. */
export default async function PolicyPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tp = await getTranslations("sgi.policy");
  const format = await getFormatter();
  const [p, perms] = await Promise.all([getPolicies(ctx.db), canManagePolicy(ctx)]);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const hasVersions = !!p.current || p.history.length > 0;

  return (
    <>
      <PageHeader
        title={t("nav.tools.policy")}
        subtitle={t("nav.toolDescriptions.policy")}
        actions={
          perms.manage && !p.draft ? (
            <ModalButton label={tp("newVersion")} title={tp("newVersion")}>
              <ActionForm
                id="create-policy"
                action={savePolicyDraftAction}
                submitLabel={tp("saveDraft")}
              >
                <PolicyFields
                  defaults={p.current ?? undefined}
                  needsSummary={hasVersions}
                  prefix="pn"
                />
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <div className="space-y-6">
        {p.current ? (
          <Card className="p-6" data-testid="current-policy">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{p.current.title}</h2>
              <span className="text-sm text-slate-500">
                {tp("versionN", { n: p.current.version })} ·{" "}
                {tp("approvedBy", {
                  name: p.current.approvedBy ?? "—",
                  date: date(p.current.approvedAt),
                })}
              </span>
            </div>
            <p className="leading-relaxed whitespace-pre-line text-slate-800">
              {p.current.content}
            </p>
            {p.current.objectives && (
              <>
                <h3 className="mt-5 mb-1 font-semibold text-slate-900">
                  {tp("fields.objectives")}
                </h3>
                <p className="whitespace-pre-line text-slate-700">{p.current.objectives}</p>
              </>
            )}
          </Card>
        ) : (
          <Alert tone="warning">{tp("none")}</Alert>
        )}

        {p.draft && (
          <Section
            title={`${tp("draft")} · ${tp("versionN", { n: p.draft.version })}`}
            actions={<StatusBadge value="DRAFT" label={tp("status.DRAFT")} />}
          >
            <p className="mb-4 text-sm text-slate-500">
              {tp("preparedBy", { name: p.draft.preparedBy ?? "—" })}
            </p>
            {perms.manage ? (
              <ActionForm
                id="edit-policy"
                action={savePolicyDraftAction}
                hidden={{ id: p.draft.id }}
                submitLabel={tp("saveDraft")}
              >
                <PolicyFields defaults={p.draft} needsSummary={p.draft.version > 1} prefix="pd" />
              </ActionForm>
            ) : (
              <p className="whitespace-pre-line text-slate-800">{p.draft.content}</p>
            )}
            {perms.approve && p.draft.preparedById !== ctx.actor.id && (
              <div className="mt-6 border-t border-slate-200 pt-4">
                <ActionForm
                  id="approve-policy"
                  action={approvePolicyAction}
                  hidden={{ id: p.draft.id }}
                  submitLabel={tp("approve")}
                  signature={t("documents.meanings.APPROVED")}
                >
                  <Alert tone="info">{tp("approveHelp")}</Alert>
                </ActionForm>
              </div>
            )}
          </Section>
        )}

        {(p.current || p.history.length > 0) && (
          <Section title={tp("history")}>
            <ul className="divide-y divide-slate-100 text-sm">
              {[p.current, ...p.history]
                .filter((v): v is NonNullable<typeof v> => !!v)
                .map((v) => (
                  <li key={v.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold">{tp("versionN", { n: v.version })}</span> ·{" "}
                        {v.title} · {date(v.approvedAt)}
                      </span>
                      <StatusBadge value={v.status} label={tp(`status.${v.status}`)} />
                    </div>
                    {v.changeSummary && <p className="text-xs text-slate-600">{v.changeSummary}</p>}
                    <SignaturesTable signatures={v.signatures} />
                  </li>
                ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
