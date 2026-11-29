import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { limitsText } from "@/components/warehouse/limits";
import { assessExcursionAction, excursionDeviationAction } from "@/features/warehouse/actions";
import { getExcursion } from "@/features/warehouse/excursions";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const e = await ctx.db.excursion.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: e?.code };
}

const DECISIONS = ["NO_IMPACT", "RELEASE_JUSTIFIED", "QUARANTINE", "REJECT"] as const;
const range = (min: number | null, max: number | null, unit: string) =>
  min === null ? "—" : min === max ? `${min} ${unit}` : `${min}…${max} ${unit}`;

export default async function ExcursionPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const e = await getExcursion(ctx.db, id);
  if (!e) notFound();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [qa, warehouse, processes] = await Promise.all([
    hasPermission(ctx, "QA_APPROVE"),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    ctx.db.process.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
  ]);
  const dt = (d: Date) => format.dateTime(d, { dateStyle: "short", timeStyle: "short" });
  const defaultProcess = processes.find((p) => p.code === "ALM")?.id ?? processes[0]?.id ?? "";

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{e.code}</span>}
        subtitle={`${e.area.code} · ${e.area.name}`}
        actions={<StatusBadge value={e.status} label={tw(`excursionStatus.${e.status}`)} />}
      />
      <div className="space-y-6">
        {!e.endAt && <Alert tone="warning">{tw("excursion.ongoingNotice")}</Alert>}
        <Section title={tw("excursion.fields.code")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={tw("excursion.fields.area")}>
              <Link
                href={`/almacen/areas-sensores/${e.area.id}`}
                className="text-brand-700 hover:underline"
              >
                {e.area.code} · {e.area.name}
              </Link>
            </Detail>
            <Detail label={tw("area.fields.limits")}>
              {limitsText(e.area, tw("common.noLimits"))}
            </Detail>
            <Detail label={tw("excursion.fields.startAt")}>{dt(e.startAt)}</Detail>
            <Detail label={tw("excursion.fields.endAt")}>
              {e.endAt ? dt(e.endAt) : tw("common.ongoing")}
            </Detail>
            <Detail label={tw("excursion.fields.duration")}>
              {e.minutes === null ? "—" : tw("common.minutes", { n: e.minutes })}
            </Detail>
            <Detail label={tw("excursion.fields.temperature")}>
              {range(e.minTemperature, e.maxTemperature, "°C")}
            </Detail>
            <Detail label={tw("excursion.fields.humidity")}>
              {range(e.minHumidity, e.maxHumidity, "%HR")}
            </Detail>
            <Detail label={tw("excursion.fields.readingsCount")}>{e.readingsCount}</Detail>
          </dl>
        </Section>

        <Section title={tw("excursion.readings")}>
          <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {e.readings.map((r) => (
              <li
                key={r.id}
                className="flex justify-between gap-3 rounded bg-red-50 px-2 py-1 text-red-800"
              >
                <span>{dt(r.readAt)}</span>
                <span>
                  {[
                    r.temperature !== null ? `${r.temperature} °C` : null,
                    r.humidity !== null ? `${r.humidity} %HR` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={tw("excursion.assessment")}>
          {e.status === "CLOSED" ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Detail label={tw("excursion.fields.decision")}>
                {e.decision ? tw(`excursionDecision.${e.decision}`) : "—"}
              </Detail>
              <Detail label={tw("excursion.fields.assessedBy")}>
                {e.assessedBy?.fullName ?? "—"} {e.assessedAt && `· ${dt(e.assessedAt)}`}
              </Detail>
              <Detail label={tw("excursion.fields.productImpact")}>{e.productImpact}</Detail>
              <Detail label={tw("excursion.fields.affectedLots")}>{e.affectedLots ?? "—"}</Detail>
            </dl>
          ) : qa && e.endAt ? (
            <ActionForm
              id="assess-excursion"
              action={assessExcursionAction}
              hidden={{ id: e.id }}
              submitLabel={tw("excursion.assess")}
              signature={t("documents.meanings.APPROVED")}
            >
              <Alert tone="info">{tw("excursion.assessHelp")}</Alert>
              <Field id="ex-impact" label={tw("excursion.fields.productImpact")}>
                <Textarea
                  id="ex-impact"
                  name="productImpact"
                  required
                  minLength={10}
                  maxLength={4000}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="ex-decision" label={tw("excursion.fields.decision")}>
                  <Select id="ex-decision" name="decision" defaultValue="NO_IMPACT">
                    {DECISIONS.map((d) => (
                      <option key={d} value={d}>
                        {tw(`excursionDecision.${d}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="ex-lots" label={tw("excursion.fields.affectedLots")}>
                  <Input id="ex-lots" name="affectedLots" maxLength={1000} />
                </Field>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>

        <Section title={tw("excursion.fields.deviation")}>
          {e.deviation ? (
            <Link
              href={`/calidad/desviaciones/${e.deviation.id}`}
              className="text-brand-700 font-mono hover:underline"
            >
              {e.deviation.code}
            </Link>
          ) : qa || warehouse ? (
            <ActionForm
              id="excursion-deviation"
              action={excursionDeviationAction}
              hidden={{ id: e.id }}
              submitLabel={tw("excursion.openDeviation")}
              className="flex flex-wrap items-end gap-3"
            >
              <Field id="ex-process" label={tw("excursion.fields.process")}>
                <Select id="ex-process" name="processId" defaultValue={defaultProcess} required>
                  {processes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={e.signatures} />
        </Section>
      </div>
    </>
  );
}
