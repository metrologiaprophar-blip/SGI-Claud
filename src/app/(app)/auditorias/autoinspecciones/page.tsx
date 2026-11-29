import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuditList, yearParam } from "@/components/audits/audit-list";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("selfInspections") };
}

type Props = { searchParams: Promise<{ anio?: string }> };

export default async function Page({ searchParams }: Props) {
  const { anio } = await searchParams;
  return (
    <AuditList
      toolKey="selfInspections"
      path="/auditorias/autoinspecciones"
      type="INTERNAL"
      year={yearParam(anio)}
    />
  );
}
