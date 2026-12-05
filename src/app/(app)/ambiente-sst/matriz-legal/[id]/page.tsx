import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { LegalForm } from "@/components/hse/legal-form";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { evaluateLegalAction } from "@/features/hse/actions";
import { getLegalRequirement } from "@/features/hse/environment";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.legalRequirement.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

export default async function LegalRequirementPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getLegalRequirement(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tl = await getTranslations("hse.legal");
  const format = await getFormatter();
  const [env, ohs, options, tz] = await Promise.all([
    hasPermission(ctx, "ENV_MANAGE"),
    hasPermission(ctx, "OHS_MANAGE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const canManage = env || ohs;
  const today = todayInZone(tz);
  const f = (k: string) => tl(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.title}
          </>
        }
        subtitle={r.issuer}
        actions={
          <>
            {canManage && r.active && (
              <ModalButton label={tl("evaluate")} title={tl("evaluate")}>
                <ActionForm
                  id="evaluate-legal"
                  action={evaluateLegalAction}
                  hidden={{ id: r.id }}
                  submitLabel={tl("evaluate")}
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="ev-date" label={f("evaluatedAt")}>
                      <Input
                        id="ev-date"
                        name="evaluatedAt"
                        type="date"
                        required
                        max={today}
                        defaultValue={today}
                      />
                    </Field>
                    <Field id="ev-status" label={f("status")}>
                      <Select id="ev-status" name="status" defaultValue="COMPLIANT">
                        {(["COMPLIANT", "PARTIAL", "NON_COMPLIANT"] as const).map((s) => (
                          <option key={s} value={s}>
                            {tl(`status.${s}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Field id="ev-evidence" label={f("evidence")}>
                    <Textarea
                      id="ev-evidence"
                      name="evidence"
                      required
                      minLength={5}
                      maxLength={4000}
                    />
                  </Field>
                  <Field id="ev-actions" label={f("actions")} help={tl("actionsHelp")}>
                    <Textarea
                      id="ev-actions"
                      name="actions"
                      maxLength={4000}
                      className="min-h-12"
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            {canManage && (
              <ModalButton label={tl("edit")} title={tl("edit")} variant="outline">
                <LegalForm req={r} processes={options.processes} users={options.users} />
              </ModalButton>
            )}
            <StatusBadge value={r.status} label={tl(`status.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        <Section title={tl("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("reference")}>{r.reference ?? "—"}</Detail>
            <Detail label={f("responsible")}>{r.responsible ?? "—"}</Detail>
            <Detail label={f("standards")}>
              {r.standards.map((s) => t(`nav.standards.${s}`)).join(", ") || "—"}
            </Detail>
            <Detail label={f("nextEvaluationDue")}>{date(r.nextEvaluationDue)}</Detail>
            <Detail label={f("requirement")}>{r.requirement}</Detail>
          </dl>
        </Section>
        <Section title={tl("history")}>
          {r.evaluations.length === 0 ? (
            <p className="text-sm text-slate-500">{tl("noEvaluations")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="legal-evaluations">
              {r.evaluations.map((e) => (
                <li key={e.id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {date(e.evaluatedAt)} · {e.evaluatedBy ?? "—"}
                    </span>
                    <StatusBadge value={e.status} label={tl(`status.${e.status}`)} />
                  </div>
                  <p className="text-xs text-slate-600">{e.evidence}</p>
                  {e.actions && <p className="text-xs text-amber-800">{e.actions}</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
