import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AreaOverview } from "@/components/layout/area-overview";
import { SgiDashboard } from "@/components/sgi/sgi-dashboard";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.areas");
  return { title: t("system") };
}

export default async function SgiArea() {
  const ctx = await getServiceContext();
  return (
    <>
      <AreaOverview slug="sgi" />
      <SgiDashboard db={ctx.db} />
    </>
  );
}
