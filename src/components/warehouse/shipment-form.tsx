import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Textarea } from "@/components/ui/field";
import { createShipmentAction } from "@/features/warehouse/actions";
import { ShipmentLinesField } from "./shipment-lines-field";

/** Registro de un despacho: solo lotes liberados y vigentes; control FEFO en el servidor. */
export async function ShipmentForm({
  lots,
  today,
}: {
  lots: { id: string; label: string }[];
  today: string;
}) {
  const t = await getTranslations("warehouse.shipment");
  if (lots.length === 0) return <Alert tone="warning">{t("noReleasedLots")}</Alert>;
  return (
    <ActionForm id="create-shipment" action={createShipmentAction} submitLabel={t("new")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sh-customer" label={t("fields.customer")}>
          <Input id="sh-customer" name="customer" required minLength={3} maxLength={200} />
        </Field>
        <Field id="sh-destination" label={t("fields.destination")}>
          <Input id="sh-destination" name="destination" required minLength={3} maxLength={300} />
        </Field>
        <Field id="sh-carrier" label={t("fields.carrier")}>
          <Input id="sh-carrier" name="carrier" required minLength={2} maxLength={200} />
        </Field>
        <Field id="sh-date" label={t("fields.shippedAt")}>
          <Input
            id="sh-date"
            name="shippedAt"
            type="date"
            required
            max={today}
            defaultValue={today}
          />
        </Field>
      </div>
      <fieldset className="space-y-2 rounded-lg border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-800">{t("lines")}</legend>
        <ShipmentLinesField
          lots={lots}
          labels={{
            lot: t("fields.lot"),
            quantity: t("fields.quantity"),
            unit: t("fields.unit"),
            add: t("addLine"),
            remove: t("removeLine"),
          }}
        />
      </fieldset>
      <Field id="sh-fefo" label={t("fields.fefoJustification")} help={t("fefoHelp")}>
        <Textarea id="sh-fefo" name="fefoJustification" maxLength={2000} className="min-h-12" />
      </Field>
    </ActionForm>
  );
}
