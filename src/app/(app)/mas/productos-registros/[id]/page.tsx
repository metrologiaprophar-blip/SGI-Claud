import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { PageHeader } from "@/components/ui/card";
import { ProductForm } from "@/components/warehouse/product-form";
import { getProduct } from "@/features/warehouse/products";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const p = await ctx.db.product.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: p?.code };
}

export default async function ProductPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const product = await getProduct(ctx.db, id);
  if (!product) notFound();
  const tp = await getTranslations("warehouse.product");
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const canManage = await hasPermission(ctx, "WAREHOUSE_MANAGE");
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{product.code}</span> · {product.name}
          </>
        }
        subtitle={product.presentation ?? undefined}
        actions={
          canManage ? (
            <ModalButton label={tp("edit")} title={tp("edit")} variant="outline">
              <ProductForm product={product} />
            </ModalButton>
          ) : null
        }
      />
      <div className="space-y-6">
        <Section title={tp("fields.sanitaryRegistration")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={tp("fields.sanitaryRegistration")}>
              {product.sanitaryRegistration ?? "—"}
            </Detail>
            <Detail label={tp("fields.registrationExpiry")}>
              {date(product.registrationExpiry)}
            </Detail>
            <Detail label={tp("fields.storageCondition")}>{product.storageCondition ?? "—"}</Detail>
            <Detail label={tw("common.coldChain")}>
              {product.requiresColdChain ? tw("common.yes") : tw("common.no")}
            </Detail>
          </dl>
        </Section>
        <Section title={tp("lots")}>
          {product.lots.length === 0 ? (
            <p className="text-sm text-slate-500">{tp("noLots")}</p>
          ) : (
            <table className="min-w-full text-sm" data-testid="lots-table">
              <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">{tp("fields.lotNumber")}</th>
                  <th className="py-2 pr-4">{tp("fields.manufacturingDate")}</th>
                  <th className="py-2 pr-4">{tp("fields.expiryDate")}</th>
                  <th className="py-2 pr-4">{tp("fields.lotStatus")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {product.lots.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-4 font-mono font-semibold">{l.lotNumber}</td>
                    <td className="py-2 pr-4">{date(l.manufacturingDate)}</td>
                    <td className="py-2 pr-4">{date(l.expiryDate)}</td>
                    <td className="py-2 pr-4">
                      <StatusBadge value={l.status} label={tw(`lotStatus.${l.status}`)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </>
  );
}
