import { getTranslations } from "next-intl/server";
import type { Product } from "@prisma/client";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { createProductAction, updateProductAction } from "@/features/warehouse/actions";

/** Alta o edición de un producto con su registro sanitario. */
export async function ProductForm({ product }: { product?: Product }) {
  const t = await getTranslations("warehouse.product");
  const p = product ? "pe" : "pn";
  return (
    <ActionForm
      id={product ? "edit-product" : "create-product"}
      action={product ? updateProductAction : createProductAction}
      hidden={product ? { id: product.id } : {}}
      submitLabel={product ? undefined : t("new")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-code`} label={t("fields.code")}>
          <Input
            id={`${p}-code`}
            name="code"
            required={!product}
            disabled={!!product}
            defaultValue={product?.code}
            maxLength={40}
            className="uppercase"
          />
        </Field>
        <Field id={`${p}-name`} label={t("fields.name")} className="sm:col-span-2">
          <Input
            id={`${p}-name`}
            name="name"
            required
            minLength={3}
            maxLength={200}
            defaultValue={product?.name}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-presentation`} label={t("fields.presentation")}>
          <Input
            id={`${p}-presentation`}
            name="presentation"
            maxLength={200}
            defaultValue={product?.presentation ?? ""}
          />
        </Field>
        <Field id={`${p}-storage`} label={t("fields.storageCondition")}>
          <Input
            id={`${p}-storage`}
            name="storageCondition"
            maxLength={200}
            defaultValue={product?.storageCondition ?? ""}
          />
        </Field>
        <Field id={`${p}-rs`} label={t("fields.sanitaryRegistration")}>
          <Input
            id={`${p}-rs`}
            name="sanitaryRegistration"
            maxLength={100}
            defaultValue={product?.sanitaryRegistration ?? ""}
          />
        </Field>
        <Field id={`${p}-rsexp`} label={t("fields.registrationExpiry")}>
          <Input
            id={`${p}-rsexp`}
            name="registrationExpiry"
            type="date"
            defaultValue={product?.registrationExpiry?.toISOString().slice(0, 10) ?? ""}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          name="requiresColdChain"
          defaultChecked={product?.requiresColdChain}
          className="size-4"
        />
        {t("fields.requiresColdChain")}
      </label>
      {product && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="active"
              defaultChecked={product.active}
              className="size-4"
            />
            {t("fields.active")}
          </label>
          <Field id="pe-reason" label={t("fields.reason")}>
            <Textarea
              id="pe-reason"
              name="reason"
              required
              minLength={3}
              maxLength={1000}
              className="min-h-12"
            />
          </Field>
        </>
      )}
    </ActionForm>
  );
}
