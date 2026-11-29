import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { YesNoSelect } from "@/components/warehouse/yes-no-select";
import { orgTimezone } from "@/features/quality/shared";
import { confirmDeliveryAction } from "@/features/warehouse/actions";
import { getShipment } from "@/features/warehouse/shipments";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const s = await ctx.db.shipment.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: s?.code };
}

export default async function ShipmentPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const s = await getShipment(ctx.db, id);
  if (!s) notFound();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [canManage, tz] = await Promise.all([
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    orgTimezone(ctx),
  ]);
  const f = (k: string) => tw(`shipment.fields.${k}`);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const today = todayInZone(tz);

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{s.code}</span>}
        subtitle={`${s.customer} · ${s.destination}`}
        actions={
          <>
            {s.requiresColdChain && <Badge tone="brand">{tw("common.coldChain")}</Badge>}
            <StatusBadge value={s.status} label={tw(`shipmentStatus.${s.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        <Section title={f("code")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("customer")}>{s.customer}</Detail>
            <Detail label={f("destination")}>{s.destination}</Detail>
            <Detail label={f("carrier")}>{s.carrier}</Detail>
            <Detail label={f("shippedAt")}>{date(s.shippedAt)}</Detail>
            <Detail label={f("recordedBy")}>{s.recordedBy?.fullName ?? "—"}</Detail>
            {s.fefoJustification && (
              <Detail label={f("fefoJustification")}>{s.fefoJustification}</Detail>
            )}
          </dl>
        </Section>
        <Section title={tw("shipment.lines")}>
          <table className="min-w-full text-sm" data-testid="shipment-lines">
            <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="py-2 pr-4">{tw("product.fields.product")}</th>
                <th className="py-2 pr-4">{f("lot")}</th>
                <th className="py-2 pr-4">{tw("product.fields.expiryDate")}</th>
                <th className="py-2 pr-4">{f("quantity")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {s.lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-4">
                    {l.lot.product.code} · {l.lot.product.name}
                  </td>
                  <td className="py-2 pr-4 font-mono">{l.lot.lotNumber}</td>
                  <td className="py-2 pr-4">{date(l.lot.expiryDate)}</td>
                  <td className="py-2 pr-4">
                    {l.quantity} {l.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title={tw("shipment.deliver")}>
          {s.status !== "SHIPPED" ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Detail label={f("deliveredAt")}>{s.deliveredAt ? date(s.deliveredAt) : "—"}</Detail>
              <Detail label={f("temperatureOk")}>
                {s.deliveryTemperatureOk === null
                  ? tw("common.na")
                  : s.deliveryTemperatureOk
                    ? tw("common.yes")
                    : tw("common.no")}
              </Detail>
              <Detail label={f("notes")}>{s.deliveryNotes ?? "—"}</Detail>
            </dl>
          ) : canManage ? (
            <ActionForm
              id="confirm-delivery"
              action={confirmDeliveryAction}
              hidden={{ id: s.id }}
              submitLabel={tw("shipment.deliver")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="dl-date" label={f("deliveredAt")}>
                  <Input
                    id="dl-date"
                    name="deliveredAt"
                    type="date"
                    required
                    max={today}
                    defaultValue={today}
                  />
                </Field>
                <YesNoSelect
                  id="dl-temp"
                  name="temperatureOk"
                  label={f("temperatureOk")}
                  defaultValue={s.requiresColdChain ? "yes" : ""}
                />
              </div>
              <Field id="dl-notes" label={f("notes")}>
                <Textarea id="dl-notes" name="notes" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>
      </div>
    </>
  );
}
