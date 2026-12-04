import { getTranslations } from "next-intl/server";
import { STANDARDS, type Standard } from "@/config/navigation";

/** Casillas de normas del SGI (name="standards"). */
export async function StandardsField({
  label,
  selected = [],
}: {
  label: string;
  selected?: Standard[];
}) {
  const ts = await getTranslations("nav.standards");
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-slate-700">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {STANDARDS.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="standards"
              value={s}
              defaultChecked={selected.includes(s)}
              className="size-4"
            />{" "}
            {ts(s)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
