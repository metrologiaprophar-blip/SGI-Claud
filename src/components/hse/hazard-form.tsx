import type { HazardAssessment } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ScaleSelect } from "@/components/forms/scale-select";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { saveHazardAction } from "@/features/hse/actions";

type Option = { id: string; label: string };
const TYPES = [
  "PHYSICAL",
  "CHEMICAL",
  "BIOLOGICAL",
  "ERGONOMIC",
  "PSYCHOSOCIAL",
  "MECHANICAL",
  "ELECTRICAL",
  "LOCATIVE",
] as const;
const CONTROLS = ["ELIMINATION", "SUBSTITUTION", "ENGINEERING", "ADMINISTRATIVE", "PPE"] as const;

/** Alta o reevaluación (con motivo) de una fila del IPERC. */
export async function HazardForm({
  hazard,
  processes,
  users,
}: {
  hazard?: HazardAssessment;
  processes: Option[];
  users: Option[];
}) {
  const t = await getTranslations("hse.hazard");
  const f = (k: string) => t(`fields.${k}`);
  const p = hazard ? `he-${hazard.id}` : "hn";
  return (
    <ActionForm
      id={hazard ? `edit-hazard-${hazard.code}` : "create-hazard"}
      action={saveHazardAction}
      hidden={hazard ? { id: hazard.id } : {}}
      submitLabel={hazard ? undefined : t("new")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-process`} label={f("process")}>
          <Select
            id={`${p}-process`}
            name="processId"
            required
            defaultValue={hazard?.processId ?? ""}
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
        <Field id={`${p}-activity`} label={f("activity")}>
          <Input
            id={`${p}-activity`}
            name="activity"
            required
            minLength={3}
            maxLength={200}
            defaultValue={hazard?.activity}
          />
        </Field>
        <Field id={`${p}-routine`} label={f("routine")}>
          <Select
            id={`${p}-routine`}
            name="routine"
            defaultValue={hazard?.routine === false ? "no" : "yes"}
          >
            <option value="yes">{t("routine.yes")}</option>
            <option value="no">{t("routine.no")}</option>
          </Select>
        </Field>
        <Field id={`${p}-type`} label={f("hazardType")}>
          <Select
            id={`${p}-type`}
            name="hazardType"
            defaultValue={hazard?.hazardType ?? "PHYSICAL"}
          >
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`type.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-hazard`} label={f("hazard")}>
          <Input
            id={`${p}-hazard`}
            name="hazard"
            required
            minLength={3}
            maxLength={200}
            defaultValue={hazard?.hazard}
          />
        </Field>
        <Field id={`${p}-risk`} label={f("risk")}>
          <Input
            id={`${p}-risk`}
            name="risk"
            required
            minLength={3}
            maxLength={200}
            defaultValue={hazard?.risk}
          />
        </Field>
        <ScaleSelect
          id={`${p}-p`}
          name="probability"
          label={f("probability")}
          defaultValue={hazard?.probability}
        />
        <ScaleSelect
          id={`${p}-s`}
          name="severity"
          label={f("severity")}
          defaultValue={hazard?.severity}
        />
        <Field id={`${p}-owner`} label={f("owner")}>
          <Select id={`${p}-owner`} name="ownerId" required defaultValue={hazard?.ownerId ?? ""}>
            <option value="" disabled>
              —
            </option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id={`${p}-existing`} label={f("existingControls")}>
        <Textarea
          id={`${p}-existing`}
          name="existingControls"
          maxLength={2000}
          defaultValue={hazard?.existingControls ?? ""}
          className="min-h-12"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-ctype`} label={f("controlType")}>
          <Select id={`${p}-ctype`} name="controlType" defaultValue={hazard?.controlType ?? ""}>
            <option value="">—</option>
            {CONTROLS.map((x) => (
              <option key={x} value={x}>
                {t(`control.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <ScaleSelect
          id={`${p}-rp`}
          name="residualProbability"
          label={f("residualProbability")}
          defaultValue={hazard?.residualProbability ?? null}
          optional
        />
        <ScaleSelect
          id={`${p}-rs`}
          name="residualSeverity"
          label={f("residualSeverity")}
          defaultValue={hazard?.residualSeverity ?? null}
          optional
        />
      </div>
      <Field id={`${p}-proposed`} label={f("proposedControls")} help={t("controlsHelp")}>
        <Textarea
          id={`${p}-proposed`}
          name="proposedControls"
          maxLength={2000}
          defaultValue={hazard?.proposedControls ?? ""}
          className="min-h-12"
        />
      </Field>
      {hazard && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="active"
              defaultChecked={hazard.active}
              className="size-4"
            />{" "}
            {f("active")}
          </label>
          <Field id={`${p}-reason`} label={f("reason")}>
            <Textarea
              id={`${p}-reason`}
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
