import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { CapaFormFields } from "@/components/quality/capa-form-fields";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createCapaAction } from "@/features/capa/actions";
import { listAssignableUsers } from "@/features/documents/service";
import {
  assignIncidentAction,
  closeIncidentAction,
  incidentAuthorityAction,
  investigateIncidentAction,
} from "@/features/hse/actions";
import { daysSince, getIncident } from "@/features/hse/ohs";
import { AUTHORITY_REPORT_DAYS } from "@/features/hse/rules";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const i = await ctx.db.incident.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: i?.code };
}

export default async function IncidentPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const i = await getIncident(ctx.db, id);
  if (!i) notFound();
  const t = await getTranslations();
  const ti = await getTranslations("hse.incident");
  const format = await getFormatter();
  const [ohs, qa, users, tz] = await Promise.all([
    hasPermission(ctx, "OHS_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    listAssignableUsers(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => ti(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const elapsed = daysSince(i.occurredAt);
  const authorityOverdue =
    i.needsAuthorityReport && !i.authorityReportedAt && elapsed > AUTHORITY_REPORT_DAYS;

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{i.code}</span>}
        subtitle={`${ti(`type.${i.type}`)} · ${i.location}`}
        actions={<StatusBadge value={i.status} label={ti(`status.${i.status}`)} />}
      />
      <div className="space-y-6">
        {i.needsAuthorityReport && !i.authorityReportedAt && (
          <Alert tone={authorityOverdue ? "error" : "warning"}>
            {ti("authorityNotice", { days: AUTHORITY_REPORT_DAYS, elapsed })}
          </Alert>
        )}
        <Section
          title={ti("report")}
          actions={
            ohs && i.needsAuthorityReport && !i.authorityReportedAt && i.status !== "CLOSED" ? (
              <ModalButton
                label={ti("reportAuthority")}
                title={ti("reportAuthority")}
                size="sm"
                variant="outline"
              >
                <ActionForm
                  id="incident-authority"
                  action={incidentAuthorityAction}
                  hidden={{ id: i.id }}
                  submitLabel={ti("reportAuthority")}
                >
                  <Field id="ia-date" label={f("authorityReportedAt")}>
                    <Input
                      id="ia-date"
                      name="reportedAt"
                      type="date"
                      required
                      max={today}
                      defaultValue={today}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            ) : null
          }
        >
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("occurredAt")}>
              {format.dateTime(i.occurredAt, { dateStyle: "medium", timeStyle: "short" })}
            </Detail>
            <Detail label={f("process")}>
              {i.process ? `${i.process.code} · ${i.process.name}` : "—"}
            </Detail>
            <Detail label={f("affectedPerson")}>{i.affectedPerson ?? "—"}</Detail>
            <Detail label={f("severity")}>
              {ti(`severity.${i.severity}`)}
              {i.lostDays ? ` · ${ti("lostDaysN", { n: i.lostDays })}` : ""}
            </Detail>
            <Detail label={f("description")}>{i.description}</Detail>
            <Detail label={f("immediateActions")}>{i.immediateActions ?? "—"}</Detail>
            <Detail label={f("reportedBy")}>{i.reportedBy ?? "—"}</Detail>
            <Detail label={f("authorityReportedAt")}>{date(i.authorityReportedAt)}</Detail>
          </dl>
        </Section>

        <Section
          title={ti("investigation")}
          actions={
            qa && i.status !== "CLOSED" ? (
              <ModalButton
                label={ti("createCapa")}
                title={ti("createCapa")}
                size="sm"
                variant="secondary"
              >
                <ActionForm
                  id="incident-capa"
                  action={createCapaAction}
                  submitLabel={t("quality.capa.new")}
                >
                  <input type="hidden" name="source" value="INCIDENT" />
                  <input type="hidden" name="sourceReference" value={i.code} />
                  <CapaFormFields
                    users={users}
                    today={today}
                    fixedSource
                    defaultOwnerId={i.investigatorId ?? undefined}
                    defaults={{
                      title: `${i.code}: ${i.description.slice(0, 120)}`,
                      problemStatement: i.description,
                      rootCause: i.rootCause,
                    }}
                  />
                </ActionForm>
              </ModalButton>
            ) : null
          }
        >
          {i.status === "REPORTED" ? (
            ohs ? (
              <ActionForm
                id="assign-incident"
                action={assignIncidentAction}
                hidden={{ id: i.id }}
                submitLabel={ti("assign")}
                className="flex flex-wrap items-end gap-3"
              >
                <Field id="as-inv" label={f("investigator")}>
                  <Select id="as-inv" name="investigatorId" required defaultValue="">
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
              </ActionForm>
            ) : (
              <p className="text-sm text-slate-500">{ti("waiting")}</p>
            )
          ) : i.status === "INVESTIGATING" && i.investigatorId === ctx.actor.id ? (
            <ActionForm
              id="investigate-incident"
              action={investigateIncidentAction}
              hidden={{ id: i.id }}
              submitLabel={ti("submit")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Field id="iv-imm" label={f("immediateCauses")}>
                <Textarea
                  id="iv-imm"
                  name="immediateCauses"
                  required
                  minLength={5}
                  maxLength={4000}
                  defaultValue={i.immediateCauses ?? ""}
                />
              </Field>
              <Field id="iv-root" label={f("rootCause")}>
                <Textarea
                  id="iv-root"
                  name="rootCause"
                  required
                  minLength={5}
                  maxLength={4000}
                  defaultValue={i.rootCause ?? ""}
                />
              </Field>
              <Field id="iv-lessons" label={f("lessons")}>
                <Textarea
                  id="iv-lessons"
                  name="lessons"
                  maxLength={4000}
                  defaultValue={i.lessons ?? ""}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Detail label={f("investigator")}>{i.investigator ?? "—"}</Detail>
              <Detail label={f("immediateCauses")}>{i.immediateCauses ?? "—"}</Detail>
              <Detail label={f("rootCause")}>{i.rootCause ?? "—"}</Detail>
              <Detail label={f("lessons")}>{i.lessons ?? "—"}</Detail>
            </dl>
          )}
          {i.capas.length > 0 && (
            <p className="mt-4 flex flex-wrap gap-3 text-sm">
              {i.capas.map((c) => (
                <Link
                  key={c.id}
                  href={`/calidad/capa/${c.id}`}
                  className="text-brand-700 font-mono hover:underline"
                >
                  {c.code}{" "}
                  <StatusBadge value={c.status} label={t(`quality.capa.status.${c.status}`)} />
                </Link>
              ))}
            </p>
          )}
          {i.needsCapa && i.capas.length === 0 && i.status !== "CLOSED" && (
            <p className="mt-3 text-sm text-amber-800">{ti("capaNeeded")}</p>
          )}
        </Section>

        {(i.status === "PENDING_CLOSURE" || i.status === "CLOSED") && (
          <Section title={ti("closure")}>
            {i.status === "PENDING_CLOSURE" && ohs && i.investigatorId !== ctx.actor.id ? (
              <ActionForm
                id="close-incident"
                action={closeIncidentAction}
                hidden={{ id: i.id }}
                signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
                decisions={[
                  { value: "approve", label: ti("close") },
                  { value: "return", label: ti("return"), variant: "outline" },
                ]}
              >
                <Field id="ic-comment" label={f("comment")}>
                  <Textarea id="ic-comment" name="comment" maxLength={2000} className="min-h-12" />
                </Field>
              </ActionForm>
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <Detail label={f("closedBy")}>
                  {i.closedBy ? `${i.closedBy} · ${date(i.closedAt)}` : "—"}
                </Detail>
                <Detail label={f("comment")}>{i.closeComment ?? "—"}</Detail>
              </dl>
            )}
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={i.signatures} />
        </Section>
      </div>
    </>
  );
}
