import type { ContextIssue, InterestedParty } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { StandardsField } from "@/components/forms/standards-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { Standard } from "@/config/navigation";
import { saveIssueAction, savePartyAction } from "@/features/context/actions";

const SWOT = ["STRENGTH", "WEAKNESS", "OPPORTUNITY", "THREAT"] as const;

/** Alta o edición de una cuestión del contexto (FODA). */
export async function IssueForm({
  issue,
  processes,
  defaultType,
}: {
  issue?: ContextIssue & { standards: Standard[] };
  processes: { id: string; label: string }[];
  defaultType?: (typeof SWOT)[number];
}) {
  const t = await getTranslations("sgi.context");
  const p = issue ? `ie-${issue.id}` : "in";
  return (
    <ActionForm
      id={issue ? `edit-issue-${issue.id}` : "create-issue"}
      action={saveIssueAction}
      hidden={issue ? { id: issue.id } : {}}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-type`} label={t("fields.type")}>
          <Select
            id={`${p}-type`}
            name="type"
            defaultValue={issue?.type ?? defaultType ?? "STRENGTH"}
          >
            {SWOT.map((x) => (
              <option key={x} value={x}>
                {t(`swot.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-process`} label={t("fields.process")}>
          <Select id={`${p}-process`} name="processId" defaultValue={issue?.processId ?? ""}>
            <option value="">—</option>
            {processes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id={`${p}-desc`} label={t("fields.description")}>
        <Textarea
          id={`${p}-desc`}
          name="description"
          required
          minLength={5}
          maxLength={2000}
          defaultValue={issue?.description}
          className="min-h-14"
        />
      </Field>
      <Field id={`${p}-impact`} label={t("fields.impact")}>
        <Textarea
          id={`${p}-impact`}
          name="impact"
          maxLength={2000}
          defaultValue={issue?.impact ?? ""}
          className="min-h-12"
        />
      </Field>
      <StandardsField label={t("fields.standards")} selected={issue?.standards} />
      {issue && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="active" defaultChecked={issue.active} className="size-4" />{" "}
          {t("fields.active")}
        </label>
      )}
    </ActionForm>
  );
}

/** Alta o edición de una parte interesada. */
export async function PartyForm({
  party,
}: {
  party?: InterestedParty & { standards: Standard[] };
}) {
  const t = await getTranslations("sgi.context");
  const p = party ? `pe-${party.id}` : "pn";
  return (
    <ActionForm
      id={party ? `edit-party-${party.id}` : "create-party"}
      action={savePartyAction}
      hidden={party ? { id: party.id } : {}}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-name`} label={t("fields.name")}>
          <Input
            id={`${p}-name`}
            name="name"
            required
            minLength={3}
            maxLength={200}
            defaultValue={party?.name}
          />
        </Field>
        <Field id={`${p}-type`} label={t("fields.partyType")}>
          <Select id={`${p}-type`} name="type" defaultValue={party?.type ?? "EXTERNAL"}>
            <option value="INTERNAL">{t("partyType.INTERNAL")}</option>
            <option value="EXTERNAL">{t("partyType.EXTERNAL")}</option>
          </Select>
        </Field>
      </div>
      <Field id={`${p}-needs`} label={t("fields.needs")}>
        <Textarea
          id={`${p}-needs`}
          name="needs"
          required
          minLength={5}
          maxLength={2000}
          defaultValue={party?.needs}
          className="min-h-14"
        />
      </Field>
      <Field id={`${p}-exp`} label={t("fields.expectations")}>
        <Textarea
          id={`${p}-exp`}
          name="expectations"
          maxLength={2000}
          defaultValue={party?.expectations ?? ""}
          className="min-h-12"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${p}-resp`} label={t("fields.response")}>
          <Textarea
            id={`${p}-resp`}
            name="response"
            maxLength={2000}
            defaultValue={party?.response ?? ""}
            className="min-h-12"
          />
        </Field>
        <Field id={`${p}-mon`} label={t("fields.monitoring")}>
          <Textarea
            id={`${p}-mon`}
            name="monitoring"
            maxLength={2000}
            defaultValue={party?.monitoring ?? ""}
            className="min-h-12"
          />
        </Field>
      </div>
      <StandardsField label={t("fields.standards")} selected={party?.standards} />
      {party && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="active" defaultChecked={party.active} className="size-4" />{" "}
          {t("fields.active")}
        </label>
      )}
    </ActionForm>
  );
}
