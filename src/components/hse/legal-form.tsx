import type { LegalRequirement } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { StandardsField } from "@/components/forms/standards-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { Standard } from "@/config/navigation";
import { createLegalAction, updateLegalAction } from "@/features/hse/actions";

type Option = { id: string; label: string };

/** Alta o edición (con motivo) de un requisito legal. */
export async function LegalForm({
  req,
  processes,
  users,
}: {
  req?: LegalRequirement & { standards: Standard[] };
  processes: Option[];
  users: Option[];
}) {
  const t = await getTranslations("hse.legal");
  const f = (k: string) => t(`fields.${k}`);
  const p = req ? "le" : "ln";
  return (
    <ActionForm
      id={req ? "edit-legal" : "create-legal"}
      action={req ? updateLegalAction : createLegalAction}
      hidden={req ? { id: req.id } : {}}
      submitLabel={req ? undefined : t("new")}
    >
      <Field id={`${p}-title`} label={f("title")}>
        <Input
          id={`${p}-title`}
          name="title"
          required
          minLength={3}
          maxLength={300}
          defaultValue={req?.title}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-issuer`} label={f("issuer")}>
          <Input
            id={`${p}-issuer`}
            name="issuer"
            required
            minLength={2}
            maxLength={200}
            defaultValue={req?.issuer}
          />
        </Field>
        <Field id={`${p}-reference`} label={f("reference")}>
          <Input
            id={`${p}-reference`}
            name="reference"
            maxLength={200}
            defaultValue={req?.reference ?? ""}
          />
        </Field>
        <Field id={`${p}-process`} label={f("process")}>
          <Select id={`${p}-process`} name="processId" defaultValue={req?.processId ?? ""}>
            <option value="">—</option>
            {processes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-resp`} label={f("responsible")}>
          <Select
            id={`${p}-resp`}
            name="responsibleId"
            required
            defaultValue={req?.responsibleId ?? ""}
          >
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
      <Field id={`${p}-req`} label={f("requirement")}>
        <Textarea
          id={`${p}-req`}
          name="requirement"
          required
          minLength={5}
          maxLength={4000}
          defaultValue={req?.requirement}
        />
      </Field>
      <StandardsField label={f("standards")} selected={req?.standards} />
      {req && (
        <>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="active" defaultChecked={req.active} className="size-4" />{" "}
            {f("active")}
          </label>
          <Field id="le-reason" label={f("reason")}>
            <Textarea
              id="le-reason"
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
