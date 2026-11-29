import type { AuditChecklistItem } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { Section } from "@/components/quality/stepper";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { addChecklistItemAction, checklistResultAction } from "@/features/audits/actions";

const RESULTS = ["COMPLIANT", "NON_COMPLIANT", "NOT_APPLICABLE"] as const;
const TONE = { COMPLIANT: "success", NON_COMPLIANT: "danger", NOT_APPLICABLE: "neutral" } as const;

/** Lista de verificación: en ejecución, cada ítem se evalúa en línea; antes, se pueden añadir ítems. */
export async function AuditChecklist({
  auditId,
  items,
  editable,
  canAdd,
  score,
}: {
  auditId: string;
  items: AuditChecklistItem[];
  editable: boolean;
  canAdd: boolean;
  score: number | null;
}) {
  const t = await getTranslations("audits");
  const f = (k: string) => t(`fields.${k}`);
  return (
    <Section
      title={`${t("checklist")}${score === null ? "" : ` · ${f("score")}: ${score} %`}`}
      actions={
        canAdd ? (
          <ModalButton label={t("addItem")} title={t("addItem")} size="sm" variant="outline">
            <ActionForm
              id="add-checklist-item"
              action={addChecklistItemAction}
              hidden={{ id: auditId }}
              submitLabel={t("addItem")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="ci-section" label={f("section")}>
                  <Input id="ci-section" name="section" required minLength={2} maxLength={120} />
                </Field>
                <Field id="ci-reference" label={f("reference")}>
                  <Input id="ci-reference" name="reference" maxLength={120} />
                </Field>
              </div>
              <Field id="ci-requirement" label={f("requirement")}>
                <Textarea
                  id="ci-requirement"
                  name="requirement"
                  required
                  minLength={5}
                  maxLength={1000}
                  className="min-h-14"
                />
              </Field>
            </ActionForm>
          </ModalButton>
        ) : null
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">{t("noChecklist")}</p>
      ) : (
        <ol className="divide-y divide-slate-100" data-testid="audit-checklist">
          {items.map((i) => (
            <li key={i.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1">
                  <span className="mr-2 font-mono text-xs text-slate-500">{i.position}.</span>
                  <span className="font-medium text-slate-700">{i.section}</span>
                  {i.reference && (
                    <span className="ml-2 text-xs text-slate-500">({i.reference})</span>
                  )}
                  <span className="mt-0.5 block text-slate-900">{i.requirement}</span>
                </p>
                {i.result && (
                  <span data-testid={`checklist-result-${i.position}`}>
                    <Badge tone={TONE[i.result]}>{t(`checklistResult.${i.result}`)}</Badge>
                  </span>
                )}
              </div>
              {i.notes && (
                <p className="mt-1 text-xs whitespace-pre-line text-slate-600">{i.notes}</p>
              )}
              {editable && (
                <ActionForm
                  id={`checklist-${i.position}`}
                  action={checklistResultAction}
                  hidden={{ id: auditId, itemId: i.id }}
                  submitLabel={t("saveResult")}
                  className="mt-2 flex flex-wrap items-end gap-2"
                >
                  <Field id={`r-${i.id}`} label={f("result")}>
                    <Select id={`r-${i.id}`} name="result" defaultValue={i.result ?? "COMPLIANT"}>
                      {RESULTS.map((r) => (
                        <option key={r} value={r}>
                          {t(`checklistResult.${r}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id={`n-${i.id}`} label={f("notes")} className="min-w-60 flex-1">
                    <Input
                      id={`n-${i.id}`}
                      name="notes"
                      maxLength={2000}
                      defaultValue={i.notes ?? ""}
                    />
                  </Field>
                </ActionForm>
              )}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
