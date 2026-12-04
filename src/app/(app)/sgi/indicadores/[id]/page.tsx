import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { CapaFormFields } from "@/components/quality/capa-form-fields";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { IndicatorChart } from "@/components/sgi/indicator-chart";
import { IndicatorForm } from "@/components/sgi/indicator-form";
import { sgiOptions } from "@/components/sgi/options";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { createCapaAction } from "@/features/capa/actions";
import { recordMeasurementAction } from "@/features/indicators/actions";
import { periodOf } from "@/features/indicators/rules";
import { computeIndicatorValue, getIndicator } from "@/features/indicators/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const i = await ctx.db.indicator.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: i?.code };
}

export default async function IndicatorPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const ind = await getIndicator(ctx.db, id);
  if (!ind) notFound();
  const t = await getTranslations();
  const ti = await getTranslations("sgi.indicator");
  const format = await getFormatter();
  const [manage, qa, options, tz] = await Promise.all([
    hasPermission(ctx, "SGI_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const currentPeriod = periodOf(ind.frequency, today);
  const suggested = ind.active
    ? await computeIndicatorValue(ctx, ind.source, ind.frequency, currentPeriod)
    : null;
  const canMeasure = ind.active && (manage || ind.ownerId === ctx.actor.id);
  const f = (k: string) => ti(`fields.${k}`);
  const comparator = ind.direction === "HIGHER_BETTER" ? "≥" : "≤";
  const recent = ind.measurements.slice(-12);

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{ind.code}</span> · {ind.name}
          </>
        }
        subtitle={ind.objective ?? undefined}
        actions={
          <>
            {canMeasure && (
              <ModalButton label={ti("measure")} title={ti("measure")}>
                <ActionForm
                  id="record-measurement"
                  action={recordMeasurementAction}
                  hidden={{ id: ind.id }}
                  submitLabel={ti("measure")}
                >
                  {suggested !== null && suggested !== undefined && (
                    <Alert tone="info">
                      {ti("suggested", { value: suggested, period: currentPeriod })}
                    </Alert>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      id="ms-period"
                      label={f("period")}
                      help={ti(`periodHelp.${ind.frequency}`)}
                    >
                      <Input
                        id="ms-period"
                        name="period"
                        required
                        defaultValue={currentPeriod}
                        maxLength={7}
                      />
                    </Field>
                    <Field id="ms-value" label={`${f("value")} (${ind.unit})`}>
                      <Input
                        id="ms-value"
                        name="value"
                        type="number"
                        step="any"
                        required
                        defaultValue={suggested ?? ""}
                      />
                    </Field>
                  </div>
                  <Field id="ms-comment" label={f("comment")} help={ti("commentHelp")}>
                    <Textarea
                      id="ms-comment"
                      name="comment"
                      maxLength={2000}
                      className="min-h-12"
                    />
                  </Field>
                  <Field id="ms-reason" label={f("reason")} help={ti("reasonHelp")}>
                    <Input id="ms-reason" name="reason" maxLength={500} />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            {manage && (
              <ModalButton label={ti("edit")} title={ti("edit")} variant="outline">
                <IndicatorForm
                  indicator={ind}
                  processes={options.processes}
                  users={options.users}
                />
              </ModalButton>
            )}
          </>
        }
      />
      <div className="space-y-6">
        <Section title={ti("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("target")}>{`${comparator} ${ind.target} ${ind.unit}`}</Detail>
            <Detail label={f("warning")}>
              {ind.warning === null ? "—" : `${comparator} ${ind.warning} ${ind.unit}`}
            </Detail>
            <Detail label={f("frequency")}>{ti(`frequency.${ind.frequency}`)}</Detail>
            <Detail label={f("source")}>{ti(`source.${ind.source}`)}</Detail>
            <Detail label={f("process")}>
              {ind.process ? `${ind.process.code} · ${ind.process.name}` : "—"}
            </Detail>
            <Detail label={f("owner")}>{ind.owner ?? "—"}</Detail>
            <Detail label={f("standards")}>
              {ind.standards.map((s) => t(`nav.standards.${s}`)).join(", ") || "—"}
            </Detail>
            <Detail label={f("formula")}>{ind.formula}</Detail>
          </dl>
        </Section>

        <Section title={ti("trend")}>
          {recent.length === 0 ? (
            <p className="text-sm text-slate-500">{ti("noData")}</p>
          ) : (
            <IndicatorChart
              points={recent}
              target={ind.target}
              label={ti("chartLabel", { code: ind.code })}
            />
          )}
        </Section>

        <Section title={ti("measurements")}>
          {ind.measurements.length === 0 ? (
            <p className="text-sm text-slate-500">{ti("noData")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="measurements">
              {[...ind.measurements].reverse().map((m) => {
                const ref = `${ind.code}:${m.period}`;
                const capas = ind.capas.filter((c) => c.sourceReference === ref);
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-mono font-semibold">{m.period}</span> ·{" "}
                      {format.number(m.value)} {ind.unit} ·{" "}
                      <span className="text-xs text-slate-500">
                        {m.recordedBy} · {format.dateTime(m.updatedAt, { dateStyle: "short" })}
                      </span>
                      {m.comment && (
                        <span className="block text-xs text-slate-600">{m.comment}</span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusBadge value={m.status} label={ti(`status.${m.status}`)} />
                      {capas.map((c) => (
                        <Link
                          key={c.id}
                          href={`/calidad/capa/${c.id}`}
                          className="text-brand-700 font-mono text-xs hover:underline"
                        >
                          {c.code}
                        </Link>
                      ))}
                      {m.status === "NOT_MET" && capas.length === 0 && qa && (
                        <ModalButton
                          label={ti("createCapa")}
                          title={ti("createCapa")}
                          size="sm"
                          variant="secondary"
                        >
                          <ActionForm
                            id={`indicator-capa-${m.period}`}
                            action={createCapaAction}
                            submitLabel={t("quality.capa.new")}
                          >
                            <input type="hidden" name="source" value="INDICATOR" />
                            <input type="hidden" name="sourceReference" value={ref} />
                            <CapaFormFields
                              users={options.usersFull}
                              today={today}
                              fixedSource
                              defaultOwnerId={ind.ownerId}
                              defaults={{
                                title: `${ind.code} ${m.period}: ${ind.name}`,
                                problemStatement: `${ind.name}: ${m.value} ${ind.unit} (${comparator} ${ind.target}). ${m.comment ?? ""}`,
                              }}
                            />
                          </ActionForm>
                        </ModalButton>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
