import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { AuditChecklist } from "@/components/audits/audit-checklist";
import { AuditFindings } from "@/components/audits/audit-findings";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import {
  cancelAuditAction,
  closeAuditAction,
  issueReportAction,
  startAuditAction,
} from "@/features/audits/actions";
import { getAudit } from "@/features/audits/service";
import { listAssignableUsers } from "@/features/documents/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const a = await ctx.db.audit.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: a?.code };
}

export default async function AuditPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const a = await getAudit(ctx.db, id);
  if (!a) notFound();
  const t = await getTranslations();
  const ta = await getTranslations("audits");
  const format = await getFormatter();
  const [manage, qa, users, tz] = await Promise.all([
    hasPermission(ctx, "AUDIT_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    listAssignableUsers(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const isLead = a.leadAuditorId === ctx.actor.id;
  const conductor = isLead || manage;
  const open = a.status === "PLANNED" || a.status === "IN_PROGRESS";
  const f = (k: string) => ta(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{a.code}</span> · {a.title}
          </>
        }
        subtitle={ta(`type.${a.type}`)}
        actions={
          <>
            {a.status === "PLANNED" && conductor && (
              <ActionForm
                id="start-audit"
                action={startAuditAction}
                hidden={{ id: a.id }}
                submitLabel={ta("start")}
              />
            )}
            {open && manage && (
              <ModalButton label={ta("cancel")} title={ta("cancel")} variant="outline">
                <ActionForm
                  id="cancel-audit"
                  action={cancelAuditAction}
                  hidden={{ id: a.id }}
                  submitLabel={ta("cancel")}
                >
                  <Field id="au-reason" label={f("reason")}>
                    <Textarea
                      id="au-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={a.status} label={ta(`status.${a.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {a.status === "CANCELLED" && a.cancelReason && (
          <Alert tone="warning">{a.cancelReason}</Alert>
        )}
        <Section title={f("scope")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("scope")}>{a.scope}</Detail>
            <Detail label={f("standards")}>
              {a.standards.map((s) => t(`nav.standards.${s}`)).join(", ")}
            </Detail>
            <Detail label={f("plannedDate")}>{date(a.plannedDate)}</Detail>
            <Detail label={f("leadAuditor")}>{a.lead?.fullName ?? "—"}</Detail>
            {a.auditTeam && <Detail label={f("auditTeam")}>{a.auditTeam}</Detail>}
            {a.process && (
              <Detail label={f("process")}>{`${a.process.code} · ${a.process.name}`}</Detail>
            )}
            {a.partner && (
              <Detail label={f("partner")}>
                <Link
                  href={`/mas/proveedores-clientes/${a.partner.id}`}
                  className="text-brand-700 hover:underline"
                >
                  {a.partner.code} · {a.partner.name}
                </Link>
              </Detail>
            )}
            {a.authority && <Detail label={f("authority")}>{a.authority}</Detail>}
            <Detail label={f("performedAt")}>{date(a.performedAt)}</Detail>
            <Detail label={f("score")}>{a.score === null ? "—" : `${a.score} %`}</Detail>
            {a.conclusion && <Detail label={f("conclusion")}>{a.conclusion}</Detail>}
            {a.closedBy && (
              <Detail label={f("closedBy")}>
                {a.closedBy.fullName} · {date(a.closedAt)}
              </Detail>
            )}
          </dl>
        </Section>

        <AuditChecklist
          auditId={a.id}
          items={a.checklist}
          editable={a.status === "IN_PROGRESS" && conductor}
          canAdd={open && conductor}
          score={a.liveScore}
        />

        <AuditFindings
          audit={a}
          findings={a.findings}
          canAdd={a.status === "IN_PROGRESS" && conductor}
          canCreateCapa={qa && (a.status === "IN_PROGRESS" || a.status === "REPORTED")}
          users={users}
          today={today}
        />

        {a.status === "IN_PROGRESS" && isLead && (
          <Section title={ta("report")}>
            <ActionForm
              id="issue-report"
              action={issueReportAction}
              hidden={{ id: a.id }}
              submitLabel={ta("report")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{ta("reportHelp")}</Alert>
              <Field id="rp-date" label={f("performedAt")}>
                <Input
                  id="rp-date"
                  name="performedAt"
                  type="date"
                  required
                  max={today}
                  defaultValue={today}
                />
              </Field>
              <Field id="rp-conclusion" label={f("conclusion")}>
                <Textarea
                  id="rp-conclusion"
                  name="conclusion"
                  required
                  minLength={10}
                  maxLength={4000}
                />
              </Field>
            </ActionForm>
          </Section>
        )}

        {a.status === "REPORTED" && qa && !isLead && (
          <Section title={ta("close")}>
            <ActionForm
              id="close-audit"
              action={closeAuditAction}
              hidden={{ id: a.id }}
              submitLabel={ta("close")}
              signature={t("documents.meanings.APPROVED")}
            >
              <Alert tone="info">{ta("closeHelp")}</Alert>
              <Field id="cl-comment" label={f("comment")}>
                <Textarea id="cl-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={a.signatures} />
        </Section>
      </div>
    </>
  );
}
