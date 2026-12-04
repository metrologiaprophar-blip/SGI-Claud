import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { ActionPlan } from "@/components/quality/action-plan";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { sgiOptions } from "@/components/sgi/options";
import { SnapshotView } from "@/components/sgi/snapshot-view";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import { orgTimezone } from "@/features/quality/shared";
import {
  cancelReviewAction,
  decideReviewAction,
  refreshReviewAction,
  saveReviewAction,
  submitReviewAction,
} from "@/features/reviews/actions";
import { REVIEW_INPUTS, REVIEW_OUTPUTS } from "@/features/reviews/sections";
import { getReview } from "@/features/reviews/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.managementReview.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

const GROUPS = [
  "deviations",
  "capa",
  "changes",
  "complaints",
  "audits",
  "suppliers",
  "indicators",
  "risks",
  "recalls",
  "trainingCompliancePct",
  "calibrationCompliancePct",
  "excursions",
  "previousActionsPending",
];

export default async function ReviewPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getReview(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tr = await getTranslations("sgi.review");
  const format = await getFormatter();
  const [manage, approver, qa, options, tz] = await Promise.all([
    hasPermission(ctx, "SGI_MANAGE"),
    hasPermission(ctx, "MANAGEMENT_APPROVE"),
    hasPermission(ctx, "QA_APPROVE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const editing = r.status === "IN_PREPARATION" && manage;
  const f = (k: string) => tr(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.title}
          </>
        }
        subtitle={`${date(r.periodFrom)} – ${date(r.periodTo)}`}
        actions={
          <>
            {editing && (
              <ModalButton label={tr("cancel")} title={tr("cancel")} variant="outline">
                <ActionForm
                  id="cancel-review"
                  action={cancelReviewAction}
                  hidden={{ id: r.id }}
                  submitLabel={tr("cancel")}
                >
                  <Field id="rc-reason" label={f("reason")}>
                    <Textarea
                      id="rc-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={r.status} label={tr(`status.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {r.returnComment && r.status === "IN_PREPARATION" && (
          <Alert tone="warning">{r.returnComment}</Alert>
        )}
        {r.cancelReason && <Alert tone="warning">{r.cancelReason}</Alert>}
        <Section title={tr("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("meetingDate")}>{date(r.meetingDate)}</Detail>
            <Detail label={f("participants")}>{r.participants}</Detail>
            <Detail label={f("preparedBy")}>{r.preparedBy ?? "—"}</Detail>
            <Detail label={f("approvedBy")}>
              {r.approvedBy ? `${r.approvedBy} · ${date(r.approvedAt)}` : "—"}
            </Detail>
          </dl>
        </Section>

        <Section
          title={tr("snapshotTitle")}
          actions={
            editing ? (
              <ActionForm
                id="refresh-review"
                action={refreshReviewAction}
                hidden={{ id: r.id }}
                submitLabel={tr("refresh")}
              />
            ) : null
          }
        >
          {r.snapshot ? (
            <>
              <p className="mb-3 text-xs text-slate-500">
                {tr("generatedAt", {
                  date: format.dateTime(new Date(r.snapshot.generatedAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </p>
              <SnapshotView snapshot={r.snapshot} ns="sgi.review.snapshot" groups={GROUPS} />
            </>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>

        <Section title={tr("inputsOutputs")}>
          {editing ? (
            <ActionForm
              id="save-review"
              action={saveReviewAction}
              hidden={{ id: r.id }}
              submitLabel={tr("save")}
            >
              <h3 className="font-semibold text-slate-900">{tr("inputs")}</h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {REVIEW_INPUTS.map((k) => (
                  <Field key={k} id={`in-${k}`} label={tr(`input.${k}`)}>
                    <Textarea
                      id={`in-${k}`}
                      name={`in_${k}`}
                      maxLength={8000}
                      defaultValue={r.inputs[k] ?? ""}
                      className="min-h-20"
                    />
                  </Field>
                ))}
              </div>
              <h3 className="font-semibold text-slate-900">{tr("outputs")}</h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {REVIEW_OUTPUTS.map((k) => (
                  <Field key={k} id={`out-${k}`} label={tr(`output.${k}`)}>
                    <Textarea
                      id={`out-${k}`}
                      name={`out_${k}`}
                      maxLength={8000}
                      defaultValue={r.outputs[k] ?? ""}
                      className="min-h-20"
                    />
                  </Field>
                ))}
              </div>
            </ActionForm>
          ) : (
            <div className="space-y-4">
              <dl className="grid gap-4 text-sm lg:grid-cols-2">
                {REVIEW_INPUTS.map((k) => (
                  <Detail key={k} label={tr(`input.${k}`)}>
                    {r.inputs[k] ?? "—"}
                  </Detail>
                ))}
              </dl>
              <dl className="grid gap-4 border-t border-slate-200 pt-4 text-sm lg:grid-cols-2">
                {REVIEW_OUTPUTS.map((k) => (
                  <Detail key={k} label={tr(`output.${k}`)}>
                    {r.outputs[k] ?? "—"}
                  </Detail>
                ))}
              </dl>
            </div>
          )}
        </Section>

        <Section title={tr("actions")}>
          <ActionPlan
            actions={r.actions}
            parent={{ reviewId: r.id }}
            path={`/sgi/revision-direccion/${r.id}`}
            currentUserId={ctx.actor.id}
            canExecute={r.status === "APPROVED"}
            canCancel={(manage || qa) && r.status !== "CANCELLED"}
            canAdd={manage && (r.status === "IN_PREPARATION" || r.status === "APPROVED")}
            users={options.usersFull}
            today={todayInZone(tz)}
          />
        </Section>

        {editing && (
          <Section title={tr("submit")}>
            <ActionForm
              id="submit-review"
              action={submitReviewAction}
              hidden={{ id: r.id }}
              submitLabel={tr("submit")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{tr("submitHelp")}</Alert>
            </ActionForm>
          </Section>
        )}

        {r.status === "PENDING_APPROVAL" && approver && r.preparedById !== ctx.actor.id && (
          <Section title={tr("decision")}>
            <ActionForm
              id="decide-review"
              action={decideReviewAction}
              hidden={{ id: r.id }}
              signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
              decisions={[
                { value: "approve", label: tr("approve") },
                { value: "return", label: tr("return"), variant: "outline" },
              ]}
            >
              <Field id="rd-comment" label={f("comment")}>
                <Textarea id="rd-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
