import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { YesNoSelect } from "@/components/forms/yes-no-select";
import { CapaFormFields } from "@/components/quality/capa-form-fields";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section, Stepper } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createCapaAction } from "@/features/capa/actions";
import {
  cancelComplaintAction,
  closeComplaintAction,
  reportComplaintAuthorityAction,
  saveComplaintInvestigationAction,
  submitComplaintAction,
  triageComplaintAction,
} from "@/features/complaints/actions";
import {
  AUTHORITY_CATEGORIES,
  COMPLAINT_DUE_DAYS,
  getComplaint,
} from "@/features/complaints/service";
import { listAssignableUsers } from "@/features/documents/service";
import { orgTimezone } from "@/features/quality/shared";
import { addDaysToDay, todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const c = await ctx.db.complaint.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: c?.code };
}

const STEP = {
  RECEIVED: 1,
  UNDER_INVESTIGATION: 2,
  PENDING_QA: 3,
  CLOSED: 5,
  CANCELLED: -1,
} as const;
const CLASSIFICATIONS = ["MINOR", "MAJOR", "CRITICAL"] as const;

export default async function ComplaintPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const c = await getComplaint(ctx.db, id);
  if (!c) notFound();
  const t = await getTranslations();
  const tc = await getTranslations("complaints");
  const format = await getFormatter();
  const [qa, users, tz] = await Promise.all([
    hasPermission(ctx, "QA_APPROVE"),
    listAssignableUsers(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tc(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const yn = (v: boolean | null) =>
    v === null ? "—" : v ? t("warehouse.common.yes") : t("warehouse.common.no");
  const investigator = c.investigatorId === ctx.actor.id;
  const needsAuthority = AUTHORITY_CATEGORIES.includes(c.category);
  const defaultDue = addDaysToDay(today, COMPLAINT_DUE_DAYS.MAJOR);
  const steps = ["received", "triage", "investigation", "qa", "closed"].map((k) =>
    tc(`steps.${k}`),
  );

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{c.code}</span>}
        subtitle={`${c.complainant} · ${tc(`category.${c.category}`)}`}
        actions={<StatusBadge value={c.status} label={tc(`status.${c.status}`)} />}
      />
      {c.status !== "CANCELLED" && (
        <Stepper steps={steps} current={STEP[c.status]} label={tc("stepsLabel")} />
      )}
      <div className="mt-6 space-y-6">
        {c.status === "CANCELLED" && c.cancelReason && (
          <Alert tone="warning">{c.cancelReason}</Alert>
        )}
        {needsAuthority && c.status !== "CANCELLED" && (
          <Alert tone={c.authorityReportedAt ? "success" : "warning"}>
            {c.authorityReportedAt
              ? `${f("authorityReportedAt")}: ${date(c.authorityReportedAt)}`
              : tc("authorityNotice")}
          </Alert>
        )}

        <Section
          title={tc("steps.received")}
          actions={
            qa &&
            needsAuthority &&
            !c.authorityReportedAt &&
            c.status !== "CLOSED" &&
            c.status !== "CANCELLED" ? (
              <ActionForm
                id="report-authority"
                action={reportComplaintAuthorityAction}
                hidden={{ id: c.id }}
                submitLabel={tc("reportAuthority")}
              />
            ) : null
          }
        >
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("receivedAt")}>{date(c.receivedAt)}</Detail>
            <Detail label={f("channel")}>{tc(`channel.${c.channel}`)}</Detail>
            <Detail label={f("complainant")}>{c.complainant}</Detail>
            <Detail label={f("contact")}>{c.contact ?? "—"}</Detail>
            <Detail label={f("product")}>
              {c.product ? (
                <Link
                  href={`/mas/productos-registros/${c.product.id}`}
                  className="text-brand-700 hover:underline"
                >
                  {c.product.code} · {c.product.name}
                </Link>
              ) : (
                "—"
              )}
            </Detail>
            <Detail label={f("lotNumber")}>{c.lotNumber ?? "—"}</Detail>
            <Detail label={f("sampleReceived")}>{yn(c.sampleReceived)}</Detail>
            <Detail label={f("recordedBy")}>{c.recordedBy?.fullName ?? "—"}</Detail>
            <Detail label={f("description")}>{c.description}</Detail>
          </dl>
        </Section>

        <Section title={tc("steps.triage")}>
          {c.status === "RECEIVED" ? (
            qa ? (
              <div className="space-y-4">
                <ActionForm
                  id="triage-complaint"
                  action={triageComplaintAction}
                  hidden={{ id: c.id }}
                  submitLabel={tc("triage")}
                >
                  <Alert tone="info">{tc("triageHelp")}</Alert>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field id="tr-class" label={f("classification")}>
                      <Select id="tr-class" name="classification" defaultValue="MAJOR">
                        {CLASSIFICATIONS.map((x) => (
                          <option key={x} value={x}>
                            {t(`quality.classification.${x}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="tr-inv" label={f("investigator")}>
                      <Select id="tr-inv" name="investigatorId" required defaultValue="">
                        <option value="" disabled>
                          —
                        </option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="tr-due" label={f("dueDate")}>
                      <Input
                        id="tr-due"
                        name="dueDate"
                        type="date"
                        required
                        min={today}
                        defaultValue={defaultDue}
                      />
                    </Field>
                  </div>
                </ActionForm>
                <ModalButton label={tc("cancel")} title={tc("cancel")} variant="outline" size="sm">
                  <ActionForm
                    id="cancel-complaint"
                    action={cancelComplaintAction}
                    hidden={{ id: c.id }}
                    submitLabel={tc("cancel")}
                  >
                    <Field id="cc-reason" label={f("reason")}>
                      <Textarea
                        id="cc-reason"
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                      />
                    </Field>
                  </ActionForm>
                </ModalButton>
              </div>
            ) : (
              <p className="text-sm text-slate-500">{tc("waitingQa")}</p>
            )
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Detail label={f("classification")}>
                {c.classification ? t(`quality.classification.${c.classification}`) : "—"}
              </Detail>
              <Detail label={f("investigator")}>{c.investigator?.fullName ?? "—"}</Detail>
              <Detail label={f("dueDate")}>{date(c.dueDate)}</Detail>
            </dl>
          )}
        </Section>

        {c.status !== "RECEIVED" && c.status !== "CANCELLED" && (
          <Section
            title={tc("steps.investigation")}
            actions={
              qa && c.status !== "CLOSED" ? (
                <ModalButton
                  label={tc("createCapa")}
                  title={tc("createCapa")}
                  size="sm"
                  variant="secondary"
                >
                  <ActionForm
                    id="complaint-capa"
                    action={createCapaAction}
                    submitLabel={t("quality.capa.new")}
                  >
                    <input type="hidden" name="source" value="COMPLAINT" />
                    <input type="hidden" name="sourceReference" value={c.code} />
                    <CapaFormFields
                      users={users}
                      today={today}
                      fixedSource
                      defaultOwnerId={c.investigatorId ?? undefined}
                      defaults={{
                        title: `${c.code}: ${c.description.slice(0, 120)}`,
                        problemStatement: c.description,
                        rootCause: c.rootCause,
                      }}
                    />
                  </ActionForm>
                </ModalButton>
              ) : null
            }
          >
            {c.status === "UNDER_INVESTIGATION" && investigator ? (
              <div className="space-y-4">
                <ActionForm
                  id="complaint-investigation"
                  action={saveComplaintInvestigationAction}
                  hidden={{ id: c.id }}
                  submitLabel={tc("saveDraft")}
                >
                  <Field id="ci-inv" label={f("investigation")}>
                    <Textarea
                      id="ci-inv"
                      name="investigation"
                      required
                      minLength={10}
                      maxLength={8000}
                      defaultValue={c.investigation ?? ""}
                    />
                  </Field>
                  <Field id="ci-root" label={f("rootCause")}>
                    <Textarea
                      id="ci-root"
                      name="rootCause"
                      maxLength={4000}
                      defaultValue={c.rootCause ?? ""}
                      className="min-h-14"
                    />
                  </Field>
                  <YesNoSelect
                    id="ci-justified"
                    name="justified"
                    label={f("justified")}
                    defaultValue={c.justified === null ? "" : c.justified ? "yes" : "no"}
                  />
                  <Field id="ci-response" label={f("response")}>
                    <Textarea
                      id="ci-response"
                      name="response"
                      maxLength={4000}
                      defaultValue={c.response ?? ""}
                      className="min-h-14"
                    />
                  </Field>
                </ActionForm>
                <ActionForm
                  id="submit-complaint"
                  action={submitComplaintAction}
                  hidden={{ id: c.id }}
                  submitLabel={tc("submit")}
                  signature={t("documents.meanings.AUTHORED")}
                >
                  <Alert tone="info">{tc("submitHelp")}</Alert>
                </ActionForm>
              </div>
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <Detail label={f("investigation")}>{c.investigation ?? "—"}</Detail>
                <Detail label={f("rootCause")}>{c.rootCause ?? "—"}</Detail>
                <Detail label={f("justified")}>{yn(c.justified)}</Detail>
                <Detail label={f("response")}>{c.response ?? "—"}</Detail>
                <Detail label={f("respondedAt")}>{date(c.respondedAt)}</Detail>
              </dl>
            )}
            {c.capas.length > 0 && (
              <p className="mt-4 flex flex-wrap gap-3 text-sm">
                {c.capas.map((x) => (
                  <Link
                    key={x.id}
                    href={`/calidad/capa/${x.id}`}
                    className="text-brand-700 font-mono hover:underline"
                  >
                    {x.code}{" "}
                    <StatusBadge value={x.status} label={t(`quality.capa.status.${x.status}`)} />
                  </Link>
                ))}
              </p>
            )}
          </Section>
        )}

        {(c.status === "PENDING_QA" || c.status === "CLOSED") && (
          <Section title={tc("steps.qa")}>
            {c.status === "PENDING_QA" && qa && !investigator ? (
              <ActionForm
                id="close-complaint"
                action={closeComplaintAction}
                hidden={{ id: c.id }}
                signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
                decisions={[
                  { value: "approve", label: tc("approve") },
                  { value: "return", label: tc("return"), variant: "outline" },
                ]}
              >
                <Alert tone="info">{tc("decisionHelp")}</Alert>
                <Field id="cl-comment" label={f("comment")}>
                  <Textarea id="cl-comment" name="comment" maxLength={2000} className="min-h-12" />
                </Field>
              </ActionForm>
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <Detail label={f("closedAt")}>{date(c.closedAt)}</Detail>
                <Detail label={f("comment")}>{c.closeComment ?? "—"}</Detail>
              </dl>
            )}
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={c.signatures} />
        </Section>
      </div>
    </>
  );
}
