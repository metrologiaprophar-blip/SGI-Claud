import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuditList, yearParam } from "@/components/audits/audit-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("auditPlan") };
}

type Props = { searchParams: Promise<{ anio?: string }> };

export default async function Page({ searchParams }: Props) {
  const { anio } = await searchParams;
  return <AuditList toolKey="auditPlan" path="/auditorias/plan-anual" year={yearParam(anio)} />;
}
