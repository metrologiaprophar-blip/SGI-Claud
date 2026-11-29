import { getTranslations } from "next-intl/server";
import type { StorageArea } from "@prisma/client";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createAreaAction, updateAreaAction } from "@/features/warehouse/actions";

const TYPES = [
  "AMBIENT",
  "CONTROLLED",
  "COLD",
  "FREEZER",
  "QUARANTINE",
  "REJECTED",
  "RETURNS",
] as const;

type Option = { id: string; code?: string; name?: string; fullName?: string };

/** Alta o edición de un área de almacenamiento (la edición exige motivo). */
export async function AreaForm({
  area,
  sensors,
  users,
}: {
  area?: StorageArea;
  sensors: Option[];
  users: Option[];
}) {
  const t = await getTranslations("warehouse");
  const p = area ? "ae" : "an";
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  return (
    <ActionForm
      id={area ? "edit-area" : "create-area"}
      action={area ? updateAreaAction : createAreaAction}
      hidden={area ? { id: area.id } : {}}
      submitLabel={area ? undefined : t("area.new")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-code`} label={t("area.fields.code")}>
          <Input
            id={`${p}-code`}
            name="code"
            required={!area}
            disabled={!!area}
            defaultValue={area?.code}
            maxLength={40}
            className="uppercase"
          />
        </Field>
        <Field id={`${p}-name`} label={t("area.fields.name")} className="sm:col-span-2">
          <Input
            id={`${p}-name`}
            name="name"
            required
            minLength={3}
            maxLength={120}
            defaultValue={area?.name}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-type`} label={t("area.fields.type")}>
          <Select id={`${p}-type`} name="type" defaultValue={area?.type ?? "CONTROLLED"}>
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`areaType.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-location`} label={t("area.fields.location")}>
          <Input
            id={`${p}-location`}
            name="location"
            maxLength={200}
            defaultValue={area?.location ?? ""}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        {(["tempMin", "tempMax", "humidityMin", "humidityMax"] as const).map((k) => (
          <Field key={k} id={`${p}-${k}`} label={t(`area.fields.${k}`)}>
            <Input id={`${p}-${k}`} name={k} type="number" step="any" defaultValue={n(area?.[k])} />
          </Field>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-sensor`} label={t("area.fields.sensor")}>
          <Select
            id={`${p}-sensor`}
            name="sensorEquipmentId"
            defaultValue={area?.sensorEquipmentId ?? ""}
          >
            <option value="">{t("common.noSensor")}</option>
            {sensors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-responsible`} label={t("area.fields.responsible")}>
          <Select
            id={`${p}-responsible`}
            name="responsibleId"
            required
            defaultValue={area?.responsibleId ?? ""}
          >
            <option value="" disabled>
              —
            </option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {area && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="active" defaultChecked={area.active} className="size-4" />
            {t("area.fields.active")}
          </label>
          <Field id="ae-reason" label={t("area.fields.reason")}>
            <Textarea
              id="ae-reason"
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
