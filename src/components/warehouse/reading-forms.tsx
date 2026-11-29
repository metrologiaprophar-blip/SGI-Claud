import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { importCsvAction, manualReadingAction } from "@/features/warehouse/actions";

type AreaOption = { id: string; code: string; name: string };

async function AreaChoice({
  areas,
  fixed,
  prefix,
}: {
  areas: AreaOption[];
  fixed?: AreaOption;
  prefix: string;
}) {
  const t = await getTranslations("warehouse.reading.fields");
  if (fixed) return <input type="hidden" name="areaId" value={fixed.id} />;
  return (
    <Field id={`${prefix}-area`} label={t("area")}>
      <Select id={`${prefix}-area`} name="areaId" required defaultValue="">
        <option value="" disabled>
          —
        </option>
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            {a.code} · {a.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Lectura manual (fecha y hora local de la empresa). */
export async function ManualReadingForm({
  areas,
  fixed,
  now,
}: {
  areas: AreaOption[];
  fixed?: AreaOption;
  now: string;
}) {
  const t = await getTranslations("warehouse.reading");
  return (
    <ActionForm
      id="manual-reading"
      action={manualReadingAction}
      submitLabel={t("new")}
      successMessage={t("saved")}
    >
      <AreaChoice areas={areas} fixed={fixed} prefix="mr" />
      <Field id="mr-readAt" label={t("fields.readAt")}>
        <Input
          id="mr-readAt"
          name="readAt"
          type="datetime-local"
          required
          max={now}
          defaultValue={now}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mr-temp" label={t("fields.temperature")}>
          <Input id="mr-temp" name="temperature" type="number" step="0.1" />
        </Field>
        <Field id="mr-hum" label={t("fields.humidity")}>
          <Input id="mr-hum" name="humidity" type="number" step="0.1" min={0} max={100} />
        </Field>
      </div>
    </ActionForm>
  );
}

/** Importación del CSV exportado por un datalogger. */
export async function CsvImportForm({ areas, fixed }: { areas: AreaOption[]; fixed?: AreaOption }) {
  const t = await getTranslations("warehouse.reading");
  return (
    <ActionForm
      id="import-csv"
      action={importCsvAction}
      submitLabel={t("import")}
      successMessage={t("saved")}
    >
      <AreaChoice areas={areas} fixed={fixed} prefix="ci" />
      <Field id="ci-file" label={t("fields.file")} help={t("csvHelp")}>
        <Input id="ci-file" name="file" type="file" accept=".csv,text/csv,text/plain" required />
      </Field>
    </ActionForm>
  );
}
