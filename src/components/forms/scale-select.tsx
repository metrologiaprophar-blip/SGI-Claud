import { Field, Select } from "@/components/ui/field";

/** Selector 1–5 para escalas de evaluación (frecuencia, severidad, probabilidad). */
export function ScaleSelect({
  id,
  name,
  label,
  help,
  defaultValue = 3,
  optional = false,
}: {
  id: string;
  name: string;
  label: string;
  help?: string;
  defaultValue?: number | null;
  optional?: boolean;
}) {
  return (
    <Field id={id} label={label} help={help}>
      <Select id={id} name={name} defaultValue={defaultValue === null ? "" : String(defaultValue)}>
        {optional && <option value="">—</option>}
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </Field>
  );
}
