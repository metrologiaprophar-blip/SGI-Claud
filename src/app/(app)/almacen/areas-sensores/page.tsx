import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { AreaForm } from "@/components/warehouse/area-form";
import { CodeLink } from "@/components/warehouse/code-link";
import { limitsText, readingText } from "@/components/warehouse/limits";
import { sensorOptions, userOptions } from "@/components/warehouse/options";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { listAreas } from "@/features/warehouse/areas";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("storageAreas") };
}

export default async function StorageAreasPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [areas, canManage, sensors, users] = await Promise.all([
    listAreas(ctx.db),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    sensorOptions(ctx.db),
    userOptions(ctx.db),
  ]);
  return (
    <>
      <PageHeader
        title={t("nav.tools.storageAreas")}
        subtitle={t("nav.toolDescriptions.storageAreas")}
        actions={
          canManage ? (
            <ModalButton label={tw("area.new")} title={tw("area.new")}>
              <AreaForm sensors={sensors} users={users} />
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="areas-table"
        empty={tw("area.empty")}
        headers={[
          tw("area.fields.code"),
          tw("area.fields.name"),
          tw("area.fields.type"),
          tw("area.fields.limits"),
          tw("area.fields.sensorStatus"),
          tw("area.fields.lastReading"),
          tw("area.fields.openExcursions"),
        ]}
        rows={areas.map((a) => ({
          key: a.id,
          cells: [
            <CodeLink key="c" href={`/almacen/areas-sensores/${a.id}`} code={a.code} />,
            <span key="n">
              {a.name}
              {!a.active && <Badge className="ml-2">{tw("area.inactive")}</Badge>}
            </span>,
            tw(`areaType.${a.type}`),
            limitsText(a, tw("common.noLimits")),
            a.sensor ? (
              <span key="s" className="whitespace-nowrap">
                <span className="font-mono">{a.sensor.code}</span>{" "}
                <Badge tone={a.sensorValid ? "success" : "danger"}>
                  {a.sensorValid ? tw("common.sensorValid") : tw("common.sensorInvalid")}
                </Badge>
              </span>
            ) : (
              tw("common.noSensor")
            ),
            a.lastReading ? (
              <span key="r">
                <Badge tone={a.lastReading.outOfRange ? "danger" : "success"}>
                  {readingText(a.lastReading)}
                </Badge>
                <span className="block text-xs text-slate-500">
                  {format.dateTime(a.lastReading.readAt, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </span>
            ) : (
              "—"
            ),
            a.openExcursions ? (
              <Badge key="e" tone="danger">
                {a.openExcursions}
              </Badge>
            ) : (
              "0"
            ),
          ],
        }))}
      />
    </>
  );
}
