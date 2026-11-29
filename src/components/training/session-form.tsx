import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { scheduleSessionAction } from "@/features/training/actions";

type Option = { id: string; label: string };

/** Programación de una sesión de capacitación (plan). */
export async function SessionForm({
  courses,
  users,
  today,
  fixedCourseId,
}: {
  courses: Option[];
  users: Option[];
  today: string;
  fixedCourseId?: string;
}) {
  const t = await getTranslations("training");
  const f = (k: string) => t(`fields.${k}`);
  return (
    <ActionForm id="schedule-session" action={scheduleSessionAction} submitLabel={t("newSession")}>
      {fixedCourseId ? (
        <input type="hidden" name="courseId" value={fixedCourseId} />
      ) : (
        <Field id="ss-course" label={f("course")}>
          <Select id="ss-course" name="courseId" required defaultValue="">
            <option value="" disabled>
              —
            </option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="ss-date" label={f("plannedDate")}>
          <Input id="ss-date" name="plannedDate" type="date" required defaultValue={today} />
        </Field>
        <Field id="ss-hours" label={f("durationHours")}>
          <Input
            id="ss-hours"
            name="durationHours"
            type="number"
            min={0.25}
            max={200}
            step="0.25"
            required
            defaultValue={2}
          />
        </Field>
        <Field id="ss-location" label={f("location")}>
          <Input id="ss-location" name="location" maxLength={200} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ss-trainer" label={f("trainer")}>
          <Select id="ss-trainer" name="trainerId" defaultValue="">
            <option value="">—</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="ss-external" label={f("externalTrainer")} help={t("trainerHelp")}>
          <Input id="ss-external" name="externalTrainer" maxLength={200} />
        </Field>
      </div>
    </ActionForm>
  );
}
