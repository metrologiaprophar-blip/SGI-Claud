import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Textarea } from "@/components/ui/field";
import { evaluatePartnerAction } from "@/features/partners/actions";
import { DEFAULT_WEIGHTS, EVALUATION_CRITERIA } from "@/features/partners/rules";

/** Evaluación ponderada firmada por QA: peso y puntuación (0–100) por criterio. */
export async function EvaluationForm({ partnerId, today }: { partnerId: string; today: string }) {
  const t = await getTranslations();
  const tp = await getTranslations("partners");
  return (
    <ActionForm
      id="evaluate-partner"
      action={evaluatePartnerAction}
      hidden={{ id: partnerId }}
      submitLabel={tp("evaluate")}
      signature={t("documents.meanings.APPROVED")}
    >
      <Alert tone="info">{tp("evaluateHelp")}</Alert>
      <Field id="ev-date" label={tp("fields.evaluatedAt")}>
        <Input
          id="ev-date"
          name="evaluatedAt"
          type="date"
          required
          max={today}
          defaultValue={today}
        />
      </Field>
      <table className="min-w-full text-sm">
        <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <tr>
            <th className="py-2 pr-4">{tp("criterion")}</th>
            <th className="py-2 pr-4">{tp("weight")}</th>
            <th className="py-2 pr-4">{tp("scoreLabel")}</th>
          </tr>
        </thead>
        <tbody>
          {EVALUATION_CRITERIA.map((k) => (
            <tr key={k}>
              <td className="py-1 pr-4">
                <label htmlFor={`ev-score-${k}`}>{tp(`criteria.${k}`)}</label>
              </td>
              <td className="py-1 pr-4">
                <Input
                  aria-label={`${tp("weight")} · ${tp(`criteria.${k}`)}`}
                  name={`weight_${k}`}
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={DEFAULT_WEIGHTS[k]}
                  className="w-24"
                />
              </td>
              <td className="py-1 pr-4">
                <Input
                  id={`ev-score-${k}`}
                  name={`score_${k}`}
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  className="w-24"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field id="ev-comments" label={tp("fields.comments")} help={tp("commentsHelp")}>
        <Textarea id="ev-comments" name="comments" maxLength={2000} className="min-h-12" />
      </Field>
    </ActionForm>
  );
}
