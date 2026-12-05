import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { orgTimezone } from "@/features/quality/shared";
import {
  approveProtocolAction,
  cancelValidationAction,
  decideReportAction,
  recordExecutionAction,
} from "@/features/validations/actions";
import { getValidation } from "@/features/validations/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const v = await ctx.db.validation.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: v?.code };
}

export default async function ValidationPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const v = await getValidation(ctx.db, id);
  if (!v) notFound();
  const t = await getTranslations();
  const tv = await getTranslations("production.validation");
  const format = await getFormatter();
  const [manage, qa, tz] = await Promise.all([
    hasPermission(ctx, "VALIDATION_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tv(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const who = (name: string | null, d: Date | null) => (name ? `${name} · ${date(d)}` : "—");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{v.code}</span> · {v.title}
          </>
        }
        subtitle={tv(`type.${v.type}`)}
        actions={
          <>
            {manage && (v.status === "DRAFT" || v.status === "PROTOCOL_APPROVED") && (
              <ModalButton label={tv("cancel")} title={tv("cancel")} variant="outline">
                <ActionForm
                  id="cancel-validation"
                  action={cancelValidationAction}
                  hidden={{ id: v.id }}
                  submitLabel={tv("cancel")}
                >
                  <Field id="vc-reason" label={f("reason")}>
                    <Textarea
                      id="vc-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={v.status} label={tv(`status.${v.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {v.cancelReason && <Alert tone="warning">{v.cancelReason}</Alert>}
        <Section title={tv("protocol")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("scope")}>{v.scope}</Detail>
            <Detail label={f("process")}>
              {v.process ? `${v.process.code} · ${v.process.name}` : "—"}
            </Detail>
            <Detail label={f("product")}>
              {v.product ? `${v.product.code} · ${v.product.name}` : "—"}
            </Detail>
            <Detail label={f("systemOrEquipment")}>{v.systemOrEquipment ?? "—"}</Detail>
            {v.gampCategory && (
              <Detail label={f("gampCategory")}>{tv("gampN", { n: v.gampCategory })}</Detail>
            )}
            <Detail label={f("protocolRef")}>{v.protocolRef}</Detail>
            <Detail label={f("acceptanceCriteria")}>{v.acceptanceCriteria}</Detail>
            <Detail label={f("revalidationMonths")}>{v.revalidationMonths ?? "—"}</Detail>
            <Detail label={f("preparedBy")}>{v.preparedBy ?? "—"}</Detail>
            <Detail label={f("protocolApprovedBy")}>
              {who(v.protocolApprovedBy, v.protocolApprovedAt)}
            </Detail>
          </dl>
          {v.status === "DRAFT" && qa && v.preparedById !== ctx.actor.id && (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <ActionForm
                id="approve-protocol"
                action={approveProtocolAction}
                hidden={{ id: v.id }}
                submitLabel={tv("approveProtocol")}
                signature={t("documents.meanings.APPROVED")}
              />
            </div>
          )}
        </Section>

        <Section title={tv("execution")}>
          {v.status === "PROTOCOL_APPROVED" && manage ? (
            <ActionForm
              id="record-execution"
              action={recordExecutionAction}
              hidden={{ id: v.id }}
              submitLabel={tv("recordExecution")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="ve-date" label={f("executedAt")}>
                  <Input
                    id="ve-date"
                    name="executedAt"
                    type="date"
                    required
                    max={today}
                    defaultValue={today}
                  />
                </Field>
                <Field id="ve-passed" label={f("passed")}>
                  <Select id="ve-passed" name="passed" defaultValue="yes">
                    <option value="yes">{t("warehouse.common.yes")}</option>
                    <option value="no">{t("warehouse.common.no")}</option>
                  </Select>
                </Field>
              </div>
              <Field id="ve-results" label={f("results")}>
                <Textarea id="ve-results" name="results" required minLength={10} maxLength={8000} />
              </Field>
              <Field id="ve-devs" label={f("deviationsSummary")}>
                <Textarea
                  id="ve-devs"
                  name="deviationsSummary"
                  maxLength={4000}
                  className="min-h-12"
                />
              </Field>
              <Field id="ve-conclusion" label={f("conclusion")}>
                <Textarea
                  id="ve-conclusion"
                  name="conclusion"
                  required
                  minLength={10}
                  maxLength={4000}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <Detail label={f("executedAt")}>{date(v.executedAt)}</Detail>
              <Detail label={f("executedBy")}>{v.executedBy ?? "—"}</Detail>
              <Detail label={f("passed")}>
                {v.passed === null
                  ? "—"
                  : v.passed
                    ? t("warehouse.common.yes")
                    : t("warehouse.common.no")}
              </Detail>
              <Detail label={f("results")}>{v.results ?? "—"}</Detail>
              <Detail label={f("deviationsSummary")}>{v.deviationsSummary ?? "—"}</Detail>
              <Detail label={f("conclusion")}>{v.conclusion ?? "—"}</Detail>
            </dl>
          )}
        </Section>

        <Section title={tv("report")}>
          <dl className="mb-4 grid gap-4 text-sm sm:grid-cols-2">
            <Detail label={f("reportApprovedBy")}>
              {who(v.reportApprovedBy, v.reportApprovedAt)}
            </Detail>
            <Detail label={f("revalidationDue")}>{date(v.revalidationDue)}</Detail>
          </dl>
          {v.status === "EXECUTED" && qa && v.executedById !== ctx.actor.id && (
            <ActionForm
              id="decide-report"
              action={decideReportAction}
              hidden={{ id: v.id }}
              signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
              decisions={[
                { value: "approve", label: tv("approveReport") },
                { value: "return", label: tv("return"), variant: "outline" },
              ]}
            >
              <Alert tone="info">{tv("reportHelp")}</Alert>
              <Field id="vr-comment" label={f("comment")}>
                <Textarea id="vr-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          )}
        </Section>

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={v.signatures} />
        </Section>
      </div>
    </>
  );
}
