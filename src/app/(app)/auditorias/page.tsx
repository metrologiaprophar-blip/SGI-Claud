import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuditDashboard } from "@/components/audits/audit-dashboard";
import { AreaOverview } from "@/components/layout/area-overview";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.areas");
  return { title: t("audits") };
}

export default async function AuditsArea() {
  const ctx = await getServiceContext();
  return (
    <>
      <AreaOverview slug="auditorias" />
      <AuditDashboard ctx={ctx} />
    </>
  );
}
