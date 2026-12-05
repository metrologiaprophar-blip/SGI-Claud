import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { HseDashboard } from "@/components/hse/hse-dashboard";
import { AreaOverview } from "@/components/layout/area-overview";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.areas");
  return { title: t("hse") };
}

export default async function HseArea() {
  const ctx = await getServiceContext();
  return (
    <>
      <AreaOverview slug="ambiente-sst" />
      <HseDashboard db={ctx.db} userId={ctx.actor.id} />
    </>
  );
}
