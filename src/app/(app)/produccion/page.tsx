import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AreaOverview } from "@/components/layout/area-overview";
import { ProductionDashboard } from "@/components/production/production-dashboard";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.areas");
  return { title: t("production") };
}

export default async function ProductionArea() {
  const ctx = await getServiceContext();
  return (
    <>
      <AreaOverview slug="produccion" />
      <ProductionDashboard db={ctx.db} />
    </>
  );
}
