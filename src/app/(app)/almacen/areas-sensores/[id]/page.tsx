import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { AreaForm } from "@/components/warehouse/area-form";
import { CodeLink } from "@/components/warehouse/code-link";
import { limitsText, readingText } from "@/components/warehouse/limits";
import { sensorOptions, userOptions } from "@/components/warehouse/options";
import { CsvImportForm, ManualReadingForm } from "@/components/warehouse/reading-forms";
import { TemperatureChart } from "@/components/warehouse/temperature-chart";
import { orgTimezone } from "@/features/quality/shared";
import { getArea } from "@/features/warehouse/areas";
import { localDateTimeInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const a = await ctx.db.storageArea.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: a?.code };
}

export default async function StorageAreaPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const area = await getArea(ctx.db, id);
  if (!area) notFound();
  const t = await getTranslations("warehouse");
  const format = await getFormatter();
  const [canManage, sensors, users, tz] = await Promise.all([
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    sensorOptions(ctx.db),
    userOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const dt = (d: Date) => format.dateTime(d, { dateStyle: "short", timeStyle: "short" });
  const fixed = { id: area.id, code: area.code, name: area.name };
  const latest = [...area.readings].reverse().slice(0, 50);

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{area.code}</span> · {area.name}
          </>
        }
        subtitle={t(`areaType.${area.type}`)}
        actions={
          canManage ? (
            <>
              {area.active && (
                <>
                  <ModalButton label={t("reading.new")} title={t("reading.new")} variant="outline">
                    <ManualReadingForm areas={[]} fixed={fixed} now={localDateTimeInZone(tz)} />
                  </ModalButton>
                  <ModalButton
                    label={t("reading.import")}
                    title={t("reading.import")}
                    variant="outline"
                  >
                    <CsvImportForm areas={[]} fixed={fixed} />
                  </ModalButton>
                </>
              )}
              <ModalButton label={t("area.edit")} title={t("area.edit")} variant="outline">
                <AreaForm area={area} sensors={sensors} users={users} />
              </ModalButton>
            </>
          ) : null
        }
      />
      <div className="space-y-6">
        <Section title={t("area.fields.limits")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={t("area.fields.limits")}>
              {limitsText(area, t("common.noLimits"))}
            </Detail>
            <Detail label={t("area.fields.location")}>{area.location ?? "—"}</Detail>
            <Detail label={t("area.fields.responsible")}>
              {area.responsible?.fullName ?? "—"}
            </Detail>
            <Detail label={t("area.fields.sensor")}>
              {area.sensor ? (
                <>
                  <Link
                    href={`/metrologia/equipos/${area.sensor.id}`}
                    className="text-brand-700 font-mono hover:underline"
                  >
                    {area.sensor.code}
                  </Link>{" "}
                  <Badge tone={area.sensorValid ? "success" : "danger"}>
                    {area.sensorValid ? t("common.sensorValid") : t("common.sensorInvalid")}
                  </Badge>
                </>
              ) : (
                t("common.noSensor")
              )}
            </Detail>
          </dl>
        </Section>

        <Section title={t("area.readings")}>
          <TemperatureChart
            readings={area.readings}
            min={area.tempMin}
            max={area.tempMax}
            label={t("area.chartLabel")}
          />
          <div className="mt-4 max-h-96 overflow-y-auto">
            <table className="min-w-full text-sm" data-testid="readings-table">
              <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">{t("reading.fields.readAt")}</th>
                  <th className="py-2 pr-4">{t("reading.fields.temperature")}</th>
                  <th className="py-2 pr-4">{t("reading.fields.humidity")}</th>
                  <th className="py-2 pr-4">{t("reading.fields.status")}</th>
                  <th className="py-2 pr-4">{t("reading.fields.source")}</th>
                  <th className="py-2 pr-4">{t("reading.fields.sensorCalibration")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {latest.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">
                      {t("dashboard.noReadings")}
                    </td>
                  </tr>
                )}
                {latest.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-4 whitespace-nowrap">{dt(r.readAt)}</td>
                    <td className="py-2 pr-4">{r.temperature ?? "—"}</td>
                    <td className="py-2 pr-4">{r.humidity ?? "—"}</td>
                    <td className="py-2 pr-4">
                      <Badge tone={r.outOfRange ? "danger" : "success"}>
                        {r.outOfRange ? t("common.outOfRange") : t("common.inRange")}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4">{t(`readingSource.${r.source}`)}</td>
                    <td className="py-2 pr-4">
                      {r.sensorCalibrationValid === null
                        ? "—"
                        : r.sensorCalibrationValid
                          ? t("common.yes")
                          : t("common.no")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title={t("area.excursions")}>
          {area.excursions.length === 0 ? (
            <p className="text-sm text-slate-500">{t("area.noExcursions")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {area.excursions.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    <CodeLink href={`/almacen/excursiones/${e.id}`} code={e.code} /> {dt(e.startAt)}{" "}
                    → {e.endAt ? dt(e.endAt) : t("common.ongoing")} ·{" "}
                    {readingText({ temperature: e.maxTemperature, humidity: e.maxHumidity })}
                  </span>
                  <StatusBadge value={e.status} label={t(`excursionStatus.${e.status}`)} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
