import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { EvaluationForm } from "@/components/partners/evaluation-form";
import { PartnerForm } from "@/components/partners/partner-form";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Textarea } from "@/components/ui/field";
import { suspendPartnerAction } from "@/features/partners/actions";
import { getPartner } from "@/features/partners/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const p = await ctx.db.partner.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: p?.code };
}

export default async function PartnerPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const p = await getPartner(ctx.db, id);
  if (!p) notFound();
  const t = await getTranslations();
  const tp = await getTranslations("partners");
  const ta = await getTranslations("audits");
  const format = await getFormatter();
  const [manage, qa, tz] = await Promise.all([
    hasPermission(ctx, "SUPPLIER_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => tp(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const now = new Date();

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{p.code}</span> · {p.name}
          </>
        }
        subtitle={tp(`type.${p.type}`)}
        actions={
          <>
            {manage && (
              <ModalButton label={tp("edit")} title={tp("edit")} variant="outline">
                <PartnerForm partner={p} />
              </ModalButton>
            )}
            {qa && (
              <ModalButton label={tp("evaluate")} title={tp("evaluate")}>
                <EvaluationForm partnerId={p.id} today={todayInZone(tz)} />
              </ModalButton>
            )}
            {qa && p.status !== "SUSPENDED" && (
              <ModalButton label={tp("suspend")} title={tp("suspend")} variant="danger">
                <ActionForm
                  id="suspend-partner"
                  action={suspendPartnerAction}
                  hidden={{ id: p.id }}
                  submitLabel={tp("suspend")}
                  signature={t("documents.meanings.REJECTED")}
                >
                  <Field id="sp-reason" label={f("reason")}>
                    <Textarea
                      id="sp-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={p.status} label={tp(`status.${p.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {p.statusReason && p.status !== "APPROVED" && (
          <Alert tone="warning">{p.statusReason}</Alert>
        )}
        <Section title={tp("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("category")}>{p.category ?? "—"}</Detail>
            <Detail label={f("taxId")}>{p.taxId ?? "—"}</Detail>
            <Detail label={f("country")}>{p.country ?? "—"}</Detail>
            <Detail label={f("critical")}>
              {p.critical ? t("warehouse.common.yes") : t("warehouse.common.no")}
            </Detail>
            <Detail label={f("contact")}>{p.contact ?? "—"}</Detail>
            <Detail label={f("email")}>{p.email ?? "—"}</Detail>
            <Detail label={f("phone")}>{p.phone ?? "—"}</Detail>
            <Detail label={f("licenseNumber")}>
              {p.licenseNumber ?? "—"}
              {p.licenseExpiry && (
                <Badge tone={p.licenseExpiry < now ? "danger" : "neutral"} className="ml-2">
                  {date(p.licenseExpiry)}
                </Badge>
              )}
            </Detail>
            <Detail label={f("lastScore")}>{p.lastScore ?? "—"}</Detail>
            <Detail label={f("lastEvaluatedAt")}>{date(p.lastEvaluatedAt)}</Detail>
            <Detail label={f("nextEvaluationDue")}>{date(p.nextEvaluationDue)}</Detail>
          </dl>
        </Section>

        <Section title={tp("evaluations")}>
          {p.evaluations.length === 0 ? (
            <p className="text-sm text-slate-500">{tp("noEvaluations")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="partner-evaluations">
              {p.evaluations.map((e) => (
                <li key={e.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {date(e.evaluatedAt)} · {e.evaluatedBy ?? "—"}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold">{e.totalScore}</span>
                      <StatusBadge value={e.result} label={tp(`status.${e.result}`)} />
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {e.criteria
                      .map((c) => `${tp(`criteria.${c.key}`)} ${c.score} (${c.weight})`)
                      .join(" · ")}
                  </p>
                  {e.comments && (
                    <p className="text-xs whitespace-pre-line text-slate-600">{e.comments}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {p.type !== "CUSTOMER" && (
          <Section title={tp("audits")}>
            {p.audits.length === 0 ? (
              <p className="text-sm text-slate-500">{tp("noAudits")}</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.audits.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <CodeLink href={`/auditorias/plan-anual/${a.id}`} code={a.code} /> {a.title} ·{" "}
                      {date(a.plannedDate)}
                    </span>
                    <span className="flex items-center gap-2">
                      {a.score !== null && <span>{a.score} %</span>}
                      <StatusBadge value={a.status} label={ta(`status.${a.status}`)} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={p.signatures} />
        </Section>
      </div>
    </>
  );
}
