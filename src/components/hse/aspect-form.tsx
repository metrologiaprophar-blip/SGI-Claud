import type { EnvironmentalAspect } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ScaleSelect } from "@/components/forms/scale-select";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { saveAspectAction } from "@/features/hse/actions";

type Option = { id: string; label: string };

/** Alta o reevaluación (con motivo) de un aspecto ambiental. */
export async function AspectForm({
  aspect,
  processes,
  users,
}: {
  aspect?: EnvironmentalAspect;
  processes: Option[];
  users: Option[];
}) {
  const t = await getTranslations("hse.aspect");
  const f = (k: string) => t(`fields.${k}`);
  const p = aspect ? `ae-${aspect.id}` : "an";
  return (
    <ActionForm
      id={aspect ? `edit-aspect-${aspect.code}` : "create-aspect"}
      action={saveAspectAction}
      hidden={aspect ? { id: aspect.id } : {}}
      submitLabel={aspect ? undefined : t("new")}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-process`} label={f("process")}>
          <Select
            id={`${p}-process`}
            name="processId"
            required
            defaultValue={aspect?.processId ?? ""}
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
            defaultValue={aspect?.activity}
          />
        </Field>
        <Field id={`${p}-aspect`} label={f("aspect")}>
          <Input
            id={`${p}-aspect`}
            name="aspect"
            required
            minLength={3}
            maxLength={200}
            defaultValue={aspect?.aspect}
          />
        </Field>
        <Field id={`${p}-impact`} label={f("impact")}>
          <Input
            id={`${p}-impact`}
            name="impact"
            required
            minLength={3}
            maxLength={200}
            defaultValue={aspect?.impact}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-condition`} label={f("condition")}>
          <Select
            id={`${p}-condition`}
            name="condition"
            defaultValue={aspect?.condition ?? "NORMAL"}
          >
            {(["NORMAL", "ABNORMAL", "EMERGENCY"] as const).map((c) => (
              <option key={c} value={c}>
                {t(`condition.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <ScaleSelect
          id={`${p}-frequency`}
          name="frequency"
          label={f("frequency")}
          defaultValue={aspect?.frequency}
        />
        <ScaleSelect
          id={`${p}-severity`}
          name="severity"
          label={f("severity")}
          defaultValue={aspect?.severity}
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          name="legalRequirement"
          defaultChecked={aspect?.legalRequirement}
          className="size-4"
        />{" "}
        {f("legalRequirement")}
      </label>
      <Field id={`${p}-controls`} label={f("controls")}>
        <Textarea
          id={`${p}-controls`}
          name="controls"
          maxLength={2000}
          defaultValue={aspect?.controls ?? ""}
          className="min-h-12"
        />
      </Field>
      <Field id={`${p}-owner`} label={f("owner")}>
        <Select id={`${p}-owner`} name="ownerId" required defaultValue={aspect?.ownerId ?? ""}>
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
      {aspect && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="active"
              defaultChecked={aspect.active}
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
