import type { Indicator } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { StandardsField } from "@/components/forms/standards-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { Standard } from "@/config/navigation";
import { createIndicatorAction, updateIndicatorAction } from "@/features/indicators/actions";

const FREQUENCIES = ["MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL"] as const;
const SOURCES = [
  "MANUAL",
  "TRAINING_COMPLIANCE",
  "CALIBRATION_COMPLIANCE",
  "COMPLAINTS_RECEIVED",
  "TEMPERATURE_EXCURSIONS",
  "AUDIT_PLAN_PROGRESS",
  "CAPA_ON_TIME",
] as const;

type Option = { id: string; label: string };

/** Alta o edición (con motivo) de un indicador / objetivo. */
export async function IndicatorForm({
  indicator,
  processes,
  users,
}: {
  indicator?: Indicator & { standards: Standard[] };
  processes: Option[];
  users: Option[];
}) {
  const t = await getTranslations("sgi.indicator");
  const f = (k: string) => t(`fields.${k}`);
  const p = indicator ? "ie" : "in";
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  return (
    <ActionForm
      id={indicator ? "edit-indicator" : "create-indicator"}
      action={indicator ? updateIndicatorAction : createIndicatorAction}
      hidden={indicator ? { id: indicator.id } : {}}
      submitLabel={indicator ? undefined : t("new")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-code`} label={f("code")}>
          <Input
            id={`${p}-code`}
            name="code"
            required={!indicator}
            disabled={!!indicator}
            defaultValue={indicator?.code}
            maxLength={40}
            className="uppercase"
          />
        </Field>
        <Field id={`${p}-name`} label={f("name")} className="sm:col-span-2">
          <Input
            id={`${p}-name`}
            name="name"
            required
            minLength={3}
            maxLength={200}
            defaultValue={indicator?.name}
          />
        </Field>
      </div>
      <Field id={`${p}-objective`} label={f("objective")}>
        <Input
          id={`${p}-objective`}
          name="objective"
          maxLength={300}
          defaultValue={indicator?.objective ?? ""}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-process`} label={f("process")}>
          <Select
            id={`${p}-process`}
            name="processId"
            required
            defaultValue={indicator?.processId ?? ""}
          >
            <option value="" disabled>
              —
            </option>
            {processes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-owner`} label={f("owner")}>
          <Select id={`${p}-owner`} name="ownerId" required defaultValue={indicator?.ownerId ?? ""}>
            <option value="" disabled>
              —
            </option>
            {users.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id={`${p}-formula`} label={f("formula")}>
        <Textarea
          id={`${p}-formula`}
          name="formula"
          required
          minLength={3}
          maxLength={500}
          defaultValue={indicator?.formula}
          className="min-h-12"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-unit`} label={f("unit")}>
          <Input
            id={`${p}-unit`}
            name="unit"
            required
            maxLength={30}
            defaultValue={indicator?.unit ?? "%"}
          />
        </Field>
        <Field id={`${p}-frequency`} label={f("frequency")}>
          <Select
            id={`${p}-frequency`}
            name="frequency"
            defaultValue={indicator?.frequency ?? "MONTHLY"}
          >
            {FREQUENCIES.map((x) => (
              <option key={x} value={x}>
                {t(`frequency.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-direction`} label={f("direction")}>
          <Select
            id={`${p}-direction`}
            name="direction"
            defaultValue={indicator?.direction ?? "HIGHER_BETTER"}
          >
            <option value="HIGHER_BETTER">{t("direction.HIGHER_BETTER")}</option>
            <option value="LOWER_BETTER">{t("direction.LOWER_BETTER")}</option>
          </Select>
        </Field>
        <Field id={`${p}-target`} label={f("target")}>
          <Input
            id={`${p}-target`}
            name="target"
            type="number"
            step="any"
            required
            defaultValue={n(indicator?.target)}
          />
        </Field>
        <Field id={`${p}-warning`} label={f("warning")} help={t("warningHelp")}>
          <Input
            id={`${p}-warning`}
            name="warning"
            type="number"
            step="any"
            defaultValue={n(indicator?.warning)}
          />
        </Field>
        <Field id={`${p}-source`} label={f("source")}>
          <Select id={`${p}-source`} name="source" defaultValue={indicator?.source ?? "MANUAL"}>
            {SOURCES.map((x) => (
              <option key={x} value={x}>
                {t(`source.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <StandardsField label={f("standards")} selected={indicator?.standards} />
      {indicator && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="active"
              defaultChecked={indicator.active}
              className="size-4"
            />{" "}
            {f("active")}
          </label>
          <Field id="ie-reason" label={f("reason")}>
            <Textarea
              id="ie-reason"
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
