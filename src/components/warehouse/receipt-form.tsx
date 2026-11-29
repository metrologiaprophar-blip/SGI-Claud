import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createReceiptAction } from "@/features/warehouse/actions";
import { YesNoSelect } from "@/components/forms/yes-no-select";

type Option = { id: string; code: string; name: string };

/** Registro de una recepción: el lote queda en cuarentena hasta la decisión de QA. */
export async function ReceiptForm({
  products,
  areas,
  today,
}: {
  products: Option[];
  areas: Option[];
  today: string;
}) {
  const t = await getTranslations("warehouse");
  const f = (k: string) => t(`receipt.fields.${k}`);
  return (
    <ActionForm id="create-receipt" action={createReceiptAction} submitLabel={t("receipt.new")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="rc-source" label={f("source")}>
          <Select id="rc-source" name="source" defaultValue="SUPPLIER">
            {(["SUPPLIER", "PRODUCTION", "TRANSFER"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`receiptSource.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="rc-supplier" label={f("supplier")}>
          <Input id="rc-supplier" name="supplier" maxLength={200} />
        </Field>
      </div>
      <Field id="rc-product" label={f("product")}>
        <Select id="rc-product" name="productId" required defaultValue="">
          <option value="" disabled>
            —
          </option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="rc-lot" label={f("lotNumber")}>
          <Input id="rc-lot" name="lotNumber" required maxLength={60} className="uppercase" />
        </Field>
        <Field id="rc-mfg" label={f("manufacturingDate")}>
          <Input id="rc-mfg" name="manufacturingDate" type="date" max={today} />
        </Field>
        <Field id="rc-exp" label={f("expiryDate")}>
          <Input id="rc-exp" name="expiryDate" type="date" required min={today} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="rc-qty" label={f("quantity")}>
          <Input id="rc-qty" name="quantity" type="number" step="any" min={0} required />
        </Field>
        <Field id="rc-unit" label={f("unit")}>
          <Input id="rc-unit" name="unit" required maxLength={30} />
        </Field>
        <Field id="rc-date" label={f("receivedAt")}>
          <Input
            id="rc-date"
            name="receivedAt"
            type="date"
            required
            max={today}
            defaultValue={today}
          />
        </Field>
      </div>
      <Field id="rc-area" label={f("area")}>
        <Select id="rc-area" name="areaId" defaultValue="">
          <option value="">—</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} · {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-800">{t("receipt.checks")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="rc-temp" label={f("arrivalTemperature")} help={t("receipt.coldChainHelp")}>
            <Input id="rc-temp" name="arrivalTemperature" type="number" step="0.1" />
          </Field>
          <YesNoSelect id="rc-cold" name="coldChainOk" label={f("coldChainOk")} />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="packagingOk" className="size-4" /> {f("packagingOk")}
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="documentationOk" className="size-4" /> {f("documentationOk")}
        </label>
      </fieldset>
      <Field id="rc-obs" label={f("observations")}>
        <Textarea id="rc-obs" name="observations" maxLength={2000} className="min-h-12" />
      </Field>
    </ActionForm>
  );
}
