import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AreaOverview } from "@/components/layout/area-overview";
import { WarehouseDashboard } from "@/components/warehouse/warehouse-dashboard";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.areas");
  return { title: t("warehouse") };
}

export default async function WarehouseArea() {
  const ctx = await getServiceContext();
  return (
    <>
      <AreaOverview slug="almacen" />
      <WarehouseDashboard db={ctx.db} />
    </>
  );
}
