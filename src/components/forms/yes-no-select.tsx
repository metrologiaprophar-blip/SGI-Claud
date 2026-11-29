import { getTranslations } from "next-intl/server";
import { Field, Select } from "@/components/ui/field";

/** Selector Sí / No / No aplica para condiciones opcionales (cadena de frío, temperatura). */
export async function YesNoSelect({
  id,
  name,
  label,
  help,
  defaultValue = "",
}: {
  id: string;
  name: string;
  label: string;
  help?: string;
  defaultValue?: "" | "yes" | "no";
}) {
  const t = await getTranslations("warehouse.common");
  return (
    <Field id={id} label={label} help={help}>
      <Select id={id} name={name} defaultValue={defaultValue}>
        <option value="">{t("na")}</option>
        <option value="yes">{t("yes")}</option>
        <option value="no">{t("no")}</option>
      </Select>
    </Field>
  );
}
