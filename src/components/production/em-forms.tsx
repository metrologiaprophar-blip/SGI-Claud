import type { MonitoringPoint } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import {
  createPointAction,
  recordResultAction,
  updatePointAction,
} from "@/features/env-monitoring/actions";

const GRADES = ["A", "B", "C", "D", "CNC"] as const;
const TESTS = [
  "PARTICLES_05",
  "PARTICLES_5",
  "ACTIVE_AIR",
  "SETTLE_PLATE",
  "CONTACT_PLATE",
  "GLOVE_PRINT",
] as const;

/** Alta o edición (con motivo) de un punto de monitoreo. */
export async function PointForm({
  point,
  processes,
}: {
  point?: MonitoringPoint;
  processes: { id: string; label: string }[];
}) {
  const t = await getTranslations("production.em");
  const f = (k: string) => t(`fields.${k}`);
  const p = point ? "pe" : "pn";
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  return (
    <ActionForm
      id={point ? "edit-point" : "create-point"}
      action={point ? updatePointAction : createPointAction}
      hidden={point ? { id: point.id } : {}}
      submitLabel={point ? undefined : t("newPoint")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-code`} label={f("code")}>
          <Input
            id={`${p}-code`}
            name="code"
            required={!point}
            disabled={!!point}
            defaultValue={point?.code}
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
            defaultValue={point?.name}
          />
        </Field>
        <Field id={`${p}-room`} label={f("room")}>
          <Input id={`${p}-room`} name="room" required maxLength={100} defaultValue={point?.room} />
        </Field>
        <Field id={`${p}-grade`} label={f("grade")}>
          <Select id={`${p}-grade`} name="grade" defaultValue={point?.grade ?? "C"}>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {t(`grade.${g}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-test`} label={f("testType")}>
          <Select id={`${p}-test`} name="testType" defaultValue={point?.testType ?? "SETTLE_PLATE"}>
            {TESTS.map((x) => (
              <option key={x} value={x}>
                {t(`test.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-alert`} label={f("alertLimit")}>
          <Input
            id={`${p}-alert`}
            name="alertLimit"
            type="number"
            step="any"
            min={0}
            defaultValue={n(point?.alertLimit)}
          />
        </Field>
        <Field id={`${p}-action`} label={f("actionLimit")} help={t("actionHelp")}>
          <Input
            id={`${p}-action`}
            name="actionLimit"
            type="number"
            step="any"
            min={0}
            defaultValue={n(point?.actionLimit)}
          />
        </Field>
        <Field id={`${p}-process`} label={f("process")}>
          <Select
            id={`${p}-process`}
            name="processId"
            required
            defaultValue={
              point?.processId ?? processes.find((x) => x.label.startsWith("PRO "))?.id ?? ""
            }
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
      </div>
      {point && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="active" defaultChecked={point.active} className="size-4" />{" "}
            {f("active")}
          </label>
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
        </>
      )}
    </ActionForm>
  );
}

/** Registro de un resultado en un punto (fecha y hora local). */
export async function ResultForm({ point, now }: { point: MonitoringPoint; now: string }) {
  const t = await getTranslations("production.em");
  const f = (k: string) => t(`fields.${k}`);
  return (
    <ActionForm
      id={`record-result-${point.code}`}
      action={recordResultAction}
      hidden={{ pointId: point.id }}
      submitLabel={t("record")}
    >
      <p className="text-sm text-slate-600">
        {t("limitsText", {
          alert: point.alertLimit ?? "—",
          action: point.actionLimit,
          unit: point.unit,
        })}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`rr-${point.id}-at`} label={f("sampledAt")}>
          <Input
            id={`rr-${point.id}-at`}
            name="sampledAt"
            type="datetime-local"
            required
            max={now}
            defaultValue={now}
          />
        </Field>
        <Field id={`rr-${point.id}-value`} label={`${f("value")} (${point.unit})`}>
          <Input
            id={`rr-${point.id}-value`}
            name="value"
            type="number"
            step="any"
            min={0}
            required
          />
        </Field>
      </div>
      <Field id={`rr-${point.id}-comment`} label={f("comment")} help={t("commentHelp")}>
        <Textarea
          id={`rr-${point.id}-comment`}
          name="comment"
          maxLength={2000}
          className="min-h-12"
        />
      </Field>
    </ActionForm>
  );
}
