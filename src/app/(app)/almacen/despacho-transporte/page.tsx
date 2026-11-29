import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { CodeLink } from "@/components/warehouse/code-link";
import { lotOptions } from "@/components/warehouse/options";
import { ShipmentForm } from "@/components/warehouse/shipment-form";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { orgTimezone } from "@/features/quality/shared";
import { listShipments } from "@/features/warehouse/shipments";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("dispatch") };
}

type Props = { searchParams: Promise<{ q?: string }> };

export default async function ShipmentsPage({ searchParams }: Props) {
  const { q } = await searchParams;
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [rows, canManage, lots, tz] = await Promise.all([
    listShipments(ctx.db, { q }),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    lotOptions(ctx.db, { releasedOnly: true }),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => tw(`shipment.fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.dispatch")}
        subtitle={t("nav.toolDescriptions.dispatch")}
        actions={
          canManage ? (
            <ModalButton label={tw("shipment.new")} title={tw("shipment.new")}>
              <ShipmentForm lots={lots} today={todayInZone(tz)} />
            </ModalButton>
          ) : null
        }
      />
      <form
        action="/almacen/despacho-transporte"
        method="get"
        className="mb-4 max-w-md"
        role="search"
      >
        <label htmlFor="shipment-q" className="sr-only">
          {tw("shipment.search")}
        </label>
        <Input
          id="shipment-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder={tw("shipment.search")}
        />
      </form>
      <SimpleTable
        testId="shipments-table"
        empty={tw("shipment.empty")}
        headers={[
          f("code"),
          f("shippedAt"),
          f("customer"),
          f("destination"),
          tw("shipment.lines"),
          f("status"),
        ]}
        rows={rows.map((s) => ({
          key: s.id,
          cells: [
            <CodeLink key="c" href={`/almacen/despacho-transporte/${s.id}`} code={s.code} />,
            format.dateTime(s.shippedAt, { dateStyle: "medium" }),
            s.customer,
            s.destination,
            <span key="l">
              {s.lines.map((l) => (
                <span key={l.id} className="block">
                  <span className="font-mono">{l.lot.lotNumber}</span> · {l.lot.product.code} ·{" "}
                  {l.quantity} {l.unit}
                </span>
              ))}
              {s.requiresColdChain && <Badge tone="brand">{tw("common.coldChain")}</Badge>}
            </span>,
            <StatusBadge key="s" value={s.status} label={tw(`shipmentStatus.${s.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
