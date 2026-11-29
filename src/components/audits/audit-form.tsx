import type { AuditType } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { STANDARDS } from "@/config/navigation";
import { createAuditAction } from "@/features/audits/actions";
import { CHECKLIST_TEMPLATE_KEYS } from "@/features/audits/checklists";

const TYPES: AuditType[] = ["INTERNAL", "SUPPLIER", "AUTHORITY", "CERTIFICATION"];
type Option = { id: string; label: string };

/** Alta de una auditoría del plan anual (con el tipo fijo desde las listas por tipo). */
export async function AuditForm({
  type,
  users,
  processes,
  partners,
  defaultLeadId,
  today,
}: {
  type?: AuditType;
  users: Option[];
  processes: Option[];
  partners: Option[];
  defaultLeadId: string;
  today: string;
}) {
  const t = await getTranslations("audits");
  const ts = await getTranslations("nav.standards");
  const f = (k: string) => t(`fields.${k}`);
  return (
    <ActionForm id="create-audit" action={createAuditAction} submitLabel={t("new")}>
      {type ? (
        <input type="hidden" name="type" value={type} />
      ) : (
        <Field id="au-type" label={f("type")}>
          <Select id="au-type" name="type" defaultValue="INTERNAL">
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`type.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field id="au-title" label={f("title")}>
        <Input id="au-title" name="title" required minLength={3} maxLength={200} />
      </Field>
      <Field id="au-scope" label={f("scope")}>
        <Textarea
          id="au-scope"
          name="scope"
          required
          minLength={5}
          maxLength={2000}
          className="min-h-14"
        />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">{f("standards")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {STANDARDS.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="standards" value={s} className="size-4" /> {ts(s)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="au-date" label={f("plannedDate")}>
          <Input id="au-date" name="plannedDate" type="date" required defaultValue={today} />
        </Field>
        <Field id="au-lead" label={f("leadAuditor")}>
          <Select id="au-lead" name="leadAuditorId" required defaultValue={defaultLeadId}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
        {(!type || type === "INTERNAL" || type === "CERTIFICATION") && (
          <Field id="au-process" label={f("process")}>
            <Select id="au-process" name="processId" defaultValue="">
              <option value="">—</option>
              {processes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(!type || type === "SUPPLIER") && (
          <Field id="au-partner" label={f("partner")} help={type ? undefined : t("partnerHelp")}>
            <Select id="au-partner" name="partnerId" defaultValue="" required={type === "SUPPLIER"}>
              <option value="">—</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {(!type || type === "AUTHORITY") && (
          <Field
            id="au-authority"
            label={f("authority")}
            help={type ? undefined : t("authorityHelp")}
          >
            <Input
              id="au-authority"
              name="authority"
              maxLength={200}
              required={type === "AUTHORITY"}
            />
          </Field>
        )}
        <Field id="au-template" label={f("template")}>
          <Select id="au-template" name="template" defaultValue={type === "SUPPLIER" ? "GMP" : ""}>
            <option value="">{t("template.none")}</option>
            {CHECKLIST_TEMPLATE_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`template.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id="au-team" label={f("auditTeam")}>
        <Input id="au-team" name="auditTeam" maxLength={500} />
      </Field>
    </ActionForm>
  );
}
