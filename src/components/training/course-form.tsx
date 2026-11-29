import type { TrainingCourse, TrainingType } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createCourseAction, updateCourseAction } from "@/features/training/actions";

const TYPES: TrainingType[] = [
  "INDUCTION",
  "GMP",
  "BPADT",
  "SOP",
  "SAFETY",
  "ENVIRONMENT",
  "TECHNICAL",
  "OTHER",
];

/** Alta o edición (con motivo) de un curso de capacitación. */
export async function CourseForm({
  course,
  documents,
}: {
  course?: TrainingCourse;
  documents: { id: string; label: string }[];
}) {
  const t = await getTranslations("training");
  const f = (k: string) => t(`fields.${k}`);
  const p = course ? "ce" : "cn";
  return (
    <ActionForm
      id={course ? "edit-course" : "create-course"}
      action={course ? updateCourseAction : createCourseAction}
      hidden={course ? { id: course.id } : {}}
      submitLabel={course ? undefined : t("newCourse")}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-code`} label={f("code")}>
          <Input
            id={`${p}-code`}
            name="code"
            required={!course}
            disabled={!!course}
            defaultValue={course?.code}
            maxLength={40}
            className="uppercase"
          />
        </Field>
        <Field id={`${p}-title`} label={f("title")} className="sm:col-span-2">
          <Input
            id={`${p}-title`}
            name="title"
            required
            minLength={3}
            maxLength={200}
            defaultValue={course?.title}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${p}-type`} label={f("type")}>
          <Select id={`${p}-type`} name="type" defaultValue={course?.type ?? "GMP"}>
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`type.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-validity`} label={f("validityMonths")} help={t("validityHelp")}>
          <Input
            id={`${p}-validity`}
            name="validityMonths"
            type="number"
            min={1}
            max={120}
            defaultValue={course?.validityMonths ?? ""}
          />
        </Field>
        <Field id={`${p}-pass`} label={f("passScore")}>
          <Input
            id={`${p}-pass`}
            name="passScore"
            type="number"
            min={0}
            max={100}
            step="any"
            defaultValue={course?.passScore ?? ""}
          />
        </Field>
      </div>
      <Field id={`${p}-doc`} label={f("document")}>
        <Select id={`${p}-doc`} name="documentId" defaultValue={course?.documentId ?? ""}>
          <option value="">—</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${p}-desc`} label={f("description")}>
        <Textarea
          id={`${p}-desc`}
          name="description"
          maxLength={2000}
          defaultValue={course?.description ?? ""}
          className="min-h-14"
        />
      </Field>
      {course && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="active"
              defaultChecked={course.active}
              className="size-4"
            />{" "}
            {f("active")}
          </label>
          <Field id="ce-reason" label={f("reason")}>
            <Textarea
              id="ce-reason"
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
