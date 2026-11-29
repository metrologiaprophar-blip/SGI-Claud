import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { CodeLink } from "@/components/warehouse/code-link";
import { ProductForm } from "@/components/warehouse/product-form";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { listProducts } from "@/features/warehouse/products";
import { addDays } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("products") };
}

type Props = { searchParams: Promise<{ q?: string }> };

export default async function ProductsPage({ searchParams }: Props) {
  const { q } = await searchParams;
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tp = await getTranslations("warehouse.product");
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [rows, canManage] = await Promise.all([
    listProducts(ctx.db, { q }),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
  ]);
  const soon = addDays(new Date(), 90);
  return (
    <>
      <PageHeader
        title={t("nav.tools.products")}
        subtitle={t("nav.toolDescriptions.products")}
        actions={
          canManage ? (
            <ModalButton label={tp("new")} title={tp("new")}>
              <ProductForm />
            </ModalButton>
          ) : null
        }
      />
      <form action="/mas/productos-registros" method="get" className="mb-4 max-w-md" role="search">
        <label htmlFor="product-q" className="sr-only">
          {tp("search")}
        </label>
        <Input id="product-q" name="q" type="search" defaultValue={q} placeholder={tp("search")} />
      </form>
      <SimpleTable
        testId="products-table"
        empty={tp("empty")}
        headers={[
          tp("fields.code"),
          tp("fields.name"),
          tp("fields.sanitaryRegistration"),
          tp("fields.registrationExpiry"),
          tw("common.coldChain"),
          tp("lots"),
        ]}
        rows={rows.map((p) => ({
          key: p.id,
          cells: [
            <CodeLink key="c" href={`/mas/productos-registros/${p.id}`} code={p.code} />,
            <span key="n">
              {p.name}
              {p.presentation && (
                <span className="block text-xs text-slate-500">{p.presentation}</span>
              )}
              {!p.active && <Badge className="ml-2">{tp("inactive")}</Badge>}
            </span>,
            p.sanitaryRegistration ?? "—",
            p.registrationExpiry ? (
              <Badge key="e" tone={p.registrationExpiry <= soon ? "warning" : "neutral"}>
                {format.dateTime(p.registrationExpiry, { dateStyle: "medium" })}
              </Badge>
            ) : (
              "—"
            ),
            p.requiresColdChain ? tw("common.yes") : tw("common.no"),
            p._count.lots,
          ],
        }))}
      />
    </>
  );
}
