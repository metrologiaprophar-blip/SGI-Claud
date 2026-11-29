import type { Partner, PartnerType } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createPartnerAction, updatePartnerAction } from "@/features/partners/actions";

const TYPES: PartnerType[] = ["SUPPLIER", "SERVICE", "CARRIER", "CUSTOMER"];

/** Alta o edición (con motivo) de un proveedor, prestador, transportista o cliente. */
export async function PartnerForm({
  partner,
  defaultType,
}: {
  partner?: Partner;
  defaultType?: PartnerType;
}) {
  const t = await getTranslations("partners");
  const f = (k: string) => t(`fields.${k}`);
  const p = partner ? "pe" : "pn";
  const v = (k: keyof Partner) => {
    const x = partner?.[k];
    return x === null || x === undefined ? "" : String(x);
  };
  return (
    <ActionForm
      id={partner ? "edit-partner" : "create-partner"}
      action={partner ? updatePartnerAction : createPartnerAction}
      hidden={partner ? { id: partner.id } : {}}
      submitLabel={partner ? undefined : t("new")}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!partner && (
          <Field id={`${p}-type`} label={f("type")}>
            <Select id={`${p}-type`} name="type" defaultValue={defaultType ?? "SUPPLIER"}>
              {TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`type.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id={`${p}-name`} label={f("name")} className={partner ? "sm:col-span-2" : undefined}>
          <Input
            id={`${p}-name`}
            name="name"
            required
            minLength={3}
            maxLength={200}
            defaultValue={v("name")}
          />
        </Field>
        <Field id={`${p}-category`} label={f("category")}>
          <Input
            id={`${p}-category`}
            name="category"
            maxLength={120}
            defaultValue={v("category")}
          />
        </Field>
        <Field id={`${p}-taxId`} label={f("taxId")}>
          <Input id={`${p}-taxId`} name="taxId" maxLength={30} defaultValue={v("taxId")} />
        </Field>
        <Field id={`${p}-country`} label={f("country")}>
          <Input id={`${p}-country`} name="country" maxLength={80} defaultValue={v("country")} />
        </Field>
        <Field id={`${p}-contact`} label={f("contact")}>
          <Input id={`${p}-contact`} name="contact" maxLength={120} defaultValue={v("contact")} />
        </Field>
        <Field id={`${p}-email`} label={f("email")}>
          <Input
            id={`${p}-email`}
            name="email"
            type="email"
            maxLength={200}
            defaultValue={v("email")}
          />
        </Field>
        <Field id={`${p}-phone`} label={f("phone")}>
          <Input id={`${p}-phone`} name="phone" maxLength={40} defaultValue={v("phone")} />
        </Field>
        <Field id={`${p}-license`} label={f("licenseNumber")} help={t("licenseHelp")}>
          <Input
            id={`${p}-license`}
            name="licenseNumber"
            maxLength={100}
            defaultValue={v("licenseNumber")}
          />
        </Field>
        <Field id={`${p}-licexp`} label={f("licenseExpiry")}>
          <Input
            id={`${p}-licexp`}
            name="licenseExpiry"
            type="date"
            defaultValue={partner?.licenseExpiry?.toISOString().slice(0, 10) ?? ""}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          name="critical"
          defaultChecked={partner?.critical}
          className="size-4"
        />{" "}
        {f("critical")}
      </label>
      {partner && (
        <Field id="pe-reason" label={f("reason")}>
          <Textarea
            id="pe-reason"
            name="reason"
            required
            minLength={3}
            maxLength={1000}
            className="min-h-12"
          />
        </Field>
      )}
    </ActionForm>
  );
}
