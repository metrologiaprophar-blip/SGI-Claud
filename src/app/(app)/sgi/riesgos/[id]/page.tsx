import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { ActionPlan } from "@/components/quality/action-plan";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { RiskFields, ScoreFields } from "@/components/sgi/risk-fields";
import { sgiOptions } from "@/components/sgi/options";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";
import { orgTimezone } from "@/features/quality/shared";
import { reassessRiskAction, riskStatusAction, updateRiskAction } from "@/features/risks/actions";
import { getRisk } from "@/features/risks/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.risk.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

export default async function RiskPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getRisk(ctx.db, id);
  if (!r) notFound();
  const tr = await getTranslations("sgi.risk");
  const format = await getFormatter();
  const [manage, qa, options, tz] = await Promise.all([
    hasPermission(ctx, "RISK_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const open = r.status !== "CLOSED";
  const canWork = manage || r.ownerId === ctx.actor.id;
  const f = (k: string) => tr(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const path = `/sgi/riesgos/${r.id}`;

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.title}
          </>
        }
        subtitle={tr(`category.${r.category}`)}
        actions={
          <>
            {open && manage && (
              <>
                <ModalButton label={tr("edit")} title={tr("edit")} variant="outline">
                  <ActionForm id="edit-risk" action={updateRiskAction} hidden={{ id: r.id }}>
                    <RiskFields risk={r} users={options.users} prefix="re" />
                    <Field id="re-reason" label={f("reason")}>
                      <Textarea
                        id="re-reason"
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                        className="min-h-12"
                      />
                    </Field>
                  </ActionForm>
                </ModalButton>
                <ModalButton
                  label={tr("changeStatus")}
                  title={tr("changeStatus")}
                  variant="outline"
                >
                  <ActionForm
                    id="risk-status"
                    action={riskStatusAction}
                    hidden={{ id: r.id }}
                    submitLabel={tr("changeStatus")}
                  >
                    <Field id="rs-status" label={f("status")}>
                      <Select
                        id="rs-status"
                        name="status"
                        defaultValue={r.status === "MONITORING" ? "CLOSED" : "MONITORING"}
                      >
                        {r.status !== "MONITORING" && (
                          <option value="MONITORING">{tr("status.MONITORING")}</option>
                        )}
                        <option value="CLOSED">{tr("status.CLOSED")}</option>
                      </Select>
                    </Field>
                    <Field id="rs-reason" label={f("reason")}>
                      <Textarea
                        id="rs-reason"
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                        className="min-h-12"
                      />
                    </Field>
                  </ActionForm>
                </ModalButton>
              </>
            )}
            <StatusBadge
              value={r.level}
              label={`${tr(`level.${r.level}`)} · ${f("rpn")} ${r.rpn}`}
            />
            <StatusBadge value={r.status} label={tr(`status.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {r.status === "CLOSED" && r.closeReason && <Alert tone="info">{r.closeReason}</Alert>}
        <Section title={tr("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("process")}>
              {r.process ? `${r.process.code} · ${r.process.name}` : "—"}
            </Detail>
            <Detail label={f("owner")}>{r.owner ?? "—"}</Detail>
            <Detail label={f("treatment")}>{tr(`treatment.${r.treatment}`)}</Detail>
            <Detail label={f("reviewDate")}>{date(r.reviewDate)}</Detail>
            <Detail label={f("hazard")}>{r.hazard}</Detail>
            <Detail label={f("effect")}>{r.effect}</Detail>
            <Detail label={f("currentControls")}>{r.currentControls ?? "—"}</Detail>
            <Detail label="S · P · D">{`${r.severity} · ${r.probability} · ${r.detectability}`}</Detail>
          </dl>
        </Section>

        <Section title={tr("actionPlan")}>
          <ActionPlan
            actions={r.actions}
            parent={{ riskId: r.id }}
            path={path}
            currentUserId={ctx.actor.id}
            canExecute={open}
            canCancel={open && (manage || qa)}
            canAdd={open && canWork}
            users={options.usersFull}
            today={todayInZone(tz)}
          />
        </Section>

        <Section
          title={tr("assessments")}
          actions={
            open && canWork ? (
              <ModalButton
                label={tr("reassess")}
                title={tr("reassess")}
                size="sm"
                variant="outline"
              >
                <ActionForm
                  id="reassess-risk"
                  action={reassessRiskAction}
                  hidden={{ id: r.id }}
                  submitLabel={tr("reassess")}
                >
                  <Field id="ra-kind" label={f("kind")}>
                    <Select id="ra-kind" name="kind" defaultValue="RESIDUAL">
                      <option value="RESIDUAL">{tr("kind.RESIDUAL")}</option>
                      <option value="REASSESSMENT">{tr("kind.REASSESSMENT")}</option>
                    </Select>
                  </Field>
                  <ScoreFields prefix="ra" defaults={r} />
                  <Field id="ra-rationale" label={f("rationale")}>
                    <Textarea
                      id="ra-rationale"
                      name="rationale"
                      required
                      minLength={5}
                      maxLength={2000}
                      className="min-h-12"
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            ) : null
          }
        >
          <ul className="divide-y divide-slate-100 text-sm" data-testid="risk-assessments">
            {r.assessments.map((a) => (
              <li key={a.id} className="space-y-1 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold">{tr(`kind.${a.kind}`)}</span> ·{" "}
                    {date(a.assessedAt)} · {a.assessedBy ?? "—"}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-xs">
                      {a.severity}·{a.probability}·{a.detectability} = {a.rpn}
                    </span>
                    <StatusBadge value={a.level} label={tr(`level.${a.level}`)} />
                  </span>
                </div>
                <p className="text-xs text-slate-600">{a.rationale}</p>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
