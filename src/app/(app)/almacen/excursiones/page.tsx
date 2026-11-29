import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/warehouse/code-link";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { listExcursions } from "@/features/warehouse/excursions";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("excursions") };
}

const range = (min: number | null, max: number | null, unit: string) =>
  min === null ? "—" : min === max ? `${min} ${unit}` : `${min}…${max} ${unit}`;

export default async function ExcursionsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const rows = await listExcursions(ctx.db);
  const dt = (d: Date) => format.dateTime(d, { dateStyle: "short", timeStyle: "short" });
  return (
    <>
      <PageHeader
        title={t("nav.tools.excursions")}
        subtitle={t("nav.toolDescriptions.excursions")}
      />
      <SimpleTable
        testId="excursions-table"
        empty={tw("excursion.empty")}
        headers={[
          tw("excursion.fields.code"),
          tw("excursion.fields.area"),
          tw("excursion.fields.startAt"),
          tw("excursion.fields.endAt"),
          tw("excursion.fields.temperature"),
          tw("excursion.fields.humidity"),
          tw("excursion.fields.status"),
        ]}
        rows={rows.map((e) => ({
          key: e.id,
          cells: [
            <CodeLink key="c" href={`/almacen/excursiones/${e.id}`} code={e.code} />,
            `${e.area.code} · ${e.area.name}`,
            dt(e.startAt),
            e.endAt ? dt(e.endAt) : tw("common.ongoing"),
            range(e.minTemperature, e.maxTemperature, "°C"),
            range(e.minHumidity, e.maxHumidity, "%HR"),
            <StatusBadge key="s" value={e.status} label={tw(`excursionStatus.${e.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
