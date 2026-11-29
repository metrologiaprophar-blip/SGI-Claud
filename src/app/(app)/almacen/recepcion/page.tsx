import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/warehouse/code-link";
import { areaOptions, productOptions } from "@/components/warehouse/options";
import { ReceiptForm } from "@/components/warehouse/receipt-form";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { orgTimezone } from "@/features/quality/shared";
import { listReceipts } from "@/features/warehouse/receipts";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("receiving") };
}

export default async function ReceiptsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [rows, canManage, products, areas, tz] = await Promise.all([
    listReceipts(ctx.db),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    productOptions(ctx.db),
    areaOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => tw(`receipt.fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.receiving")}
        subtitle={t("nav.toolDescriptions.receiving")}
        actions={
          canManage ? (
            <ModalButton label={tw("receipt.new")} title={tw("receipt.new")}>
              <ReceiptForm products={products} areas={areas} today={todayInZone(tz)} />
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="receipts-table"
        empty={tw("receipt.empty")}
        headers={[
          f("code"),
          f("receivedAt"),
          f("product"),
          f("lotNumber"),
          f("quantity"),
          f("source"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/almacen/recepcion/${r.id}`} code={r.code} />,
            format.dateTime(r.receivedAt, { dateStyle: "medium" }),
            `${r.lot.product.code} · ${r.lot.product.name}`,
            <span key="l" className="font-mono">
              {r.lot.lotNumber}
            </span>,
            `${r.quantity} ${r.unit}`,
            r.supplier ?? tw(`receiptSource.${r.source}`),
            <StatusBadge key="s" value={r.status} label={tw(`receiptStatus.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
