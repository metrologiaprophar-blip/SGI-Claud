import type { Metadata } from "next";
import type { PartnerType } from "@prisma/client";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { PartnerForm } from "@/components/partners/partner-form";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Input } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { listPartners } from "@/features/partners/service";
import { cn } from "@/lib/cn";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("suppliers") };
}

const TYPES: PartnerType[] = ["SUPPLIER", "SERVICE", "CARRIER", "CUSTOMER"];
type Props = { searchParams: Promise<{ q?: string; tipo?: string }> };

export default async function PartnersPage({ searchParams }: Props) {
  const { q, tipo } = await searchParams;
  const type = TYPES.find((x) => x === tipo);
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tp = await getTranslations("partners");
  const format = await getFormatter();
  const [rows, canManage] = await Promise.all([
    listPartners(ctx.db, { q, type }),
    hasPermission(ctx, "SUPPLIER_MANAGE"),
  ]);
  const f = (k: string) => tp(`fields.${k}`);
  const now = new Date();
  const tab = (value: PartnerType | undefined, label: string) => (
    <Link
      key={value ?? "all"}
      href={value ? `/mas/proveedores-clientes?tipo=${value}` : "/mas/proveedores-clientes"}
      aria-current={type === value ? "page" : undefined}
      className={cn(
        "rounded-full px-3 py-1 text-sm",
        type === value
          ? "bg-brand-700 text-white"
          : "bg-slate-100 text-slate-700 hover:bg-slate-200",
      )}
    >
      {label}
    </Link>
  );
  return (
    <>
      <PageHeader
        title={t("nav.tools.suppliers")}
        subtitle={t("nav.toolDescriptions.suppliers")}
        actions={
          canManage ? (
            <ModalButton label={tp("new")} title={tp("new")}>
              <PartnerForm defaultType={type} />
            </ModalButton>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {tab(undefined, tp("all"))}
        {TYPES.map((x) => tab(x, tp(`typePlural.${x}`)))}
      </div>
      <form action="/mas/proveedores-clientes" method="get" className="mb-4 max-w-md" role="search">
        {type && <input type="hidden" name="tipo" value={type} />}
        <label htmlFor="partner-q" className="sr-only">
          {tp("search")}
        </label>
        <Input id="partner-q" name="q" type="search" defaultValue={q} placeholder={tp("search")} />
      </form>
      <SimpleTable
        testId="partners-table"
        empty={tp("empty")}
        headers={[
          f("code"),
          f("name"),
          f("type"),
          f("category"),
          f("lastScore"),
          f("nextEvaluationDue"),
          f("status"),
        ]}
        rows={rows.map((p) => ({
          key: p.id,
          cells: [
            <CodeLink key="c" href={`/mas/proveedores-clientes/${p.id}`} code={p.code} />,
            <span key="n">
              {p.name}
              {p.critical && (
                <Badge tone="brand" className="ml-2">
                  {f("critical")}
                </Badge>
              )}
            </span>,
            tp(`type.${p.type}`),
            p.category ?? "—",
            p.lastScore === null ? "—" : p.lastScore,
            p.nextEvaluationDue ? (
              <Badge key="d" tone={p.nextEvaluationDue < now ? "danger" : "neutral"}>
                {format.dateTime(p.nextEvaluationDue, { dateStyle: "medium" })}
              </Badge>
            ) : (
              "—"
            ),
            <StatusBadge key="s" value={p.status} label={tp(`status.${p.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
