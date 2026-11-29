import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/warehouse/code-link";
import { readingText } from "@/components/warehouse/limits";
import { areaOptions } from "@/components/warehouse/options";
import { CsvImportForm, ManualReadingForm } from "@/components/warehouse/reading-forms";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { orgTimezone } from "@/features/quality/shared";
import { localDateTimeInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("environment") };
}

/** Registro de temperatura y humedad: últimas lecturas de todas las áreas y alta manual o por CSV. */
export default async function EnvironmentPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [areas, canManage, tz, readings] = await Promise.all([
    areaOptions(ctx.db),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    orgTimezone(ctx),
    ctx.db.environmentalReading.findMany({
      orderBy: { readAt: "desc" },
      take: 100,
      include: { area: { select: { id: true, code: true, name: true } } },
    }),
  ]);
  return (
    <>
      <PageHeader
        title={t("nav.tools.environment")}
        subtitle={t("nav.toolDescriptions.environment")}
        actions={
          canManage && areas.length > 0 ? (
            <>
              <ModalButton label={tw("reading.new")} title={tw("reading.new")}>
                <ManualReadingForm areas={areas} now={localDateTimeInZone(tz)} />
              </ModalButton>
              <ModalButton
                label={tw("reading.import")}
                title={tw("reading.import")}
                variant="outline"
              >
                <CsvImportForm areas={areas} />
              </ModalButton>
            </>
          ) : null
        }
      />
      <h2 className="mb-3 text-base font-semibold text-slate-900">{tw("reading.latest")}</h2>
      <SimpleTable
        testId="environment-table"
        empty={tw("dashboard.noReadings")}
        headers={[
          tw("reading.fields.readAt"),
          tw("reading.fields.area"),
          tw("reading.fields.temperature") + " / " + tw("reading.fields.humidity"),
          tw("reading.fields.status"),
          tw("reading.fields.source"),
        ]}
        rows={readings.map((r) => ({
          key: r.id,
          cells: [
            <span key="d" className="whitespace-nowrap">
              {format.dateTime(r.readAt, { dateStyle: "short", timeStyle: "short" })}
            </span>,
            <span key="a">
              <CodeLink href={`/almacen/areas-sensores/${r.area.id}`} code={r.area.code} />{" "}
              {r.area.name}
            </span>,
            readingText(r),
            <Badge key="s" tone={r.outOfRange ? "danger" : "success"}>
              {r.outOfRange ? tw("common.outOfRange") : tw("common.inRange")}
            </Badge>,
            tw(`readingSource.${r.source}`),
          ],
        }))}
      />
    </>
  );
}
