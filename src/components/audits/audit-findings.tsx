import type { AuditType, FindingType } from "@prisma/client";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { CapaFormFields } from "@/components/quality/capa-form-fields";
import { StatusBadge } from "@/components/quality/status-badge";
import { Section } from "@/components/quality/stepper";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { addFindingAction } from "@/features/audits/actions";
import { capaSourceFor } from "@/features/audits/service";
import { createCapaAction } from "@/features/capa/actions";

const TYPES: FindingType[] = ["CRITICAL", "MAJOR", "MINOR", "OBSERVATION", "OPPORTUNITY"];
const TONE = {
  CRITICAL: "danger",
  MAJOR: "danger",
  MINOR: "warning",
  OBSERVATION: "neutral",
  OPPORTUNITY: "brand",
} as const;

type Finding = {
  id: string;
  code: string;
  type: FindingType;
  requirement: string | null;
  description: string;
  evidence: string | null;
  needsCapa: boolean;
  capas: { id: string; code: string; status: string }[];
};

/** Hallazgos con su CAPA; QA crea la CAPA desde el hallazgo (origen auditoría o inspección). */
export async function AuditFindings({
  audit,
  findings,
  canAdd,
  canCreateCapa,
  users,
  today,
}: {
  audit: { id: string; type: AuditType };
  findings: Finding[];
  canAdd: boolean;
  canCreateCapa: boolean;
  users: { id: string; fullName: string }[];
  today: string;
}) {
  const t = await getTranslations();
  const ta = await getTranslations("audits");
  const f = (k: string) => ta(`fields.${k}`);
  return (
    <Section
      title={ta("findings")}
      actions={
        canAdd ? (
          <ModalButton
            label={ta("addFinding")}
            title={ta("addFinding")}
            size="sm"
            variant="outline"
          >
            <ActionForm
              id="add-finding"
              action={addFindingAction}
              hidden={{ id: audit.id }}
              submitLabel={ta("addFinding")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="fd-type" label={f("findingType")}>
                  <Select id="fd-type" name="type" defaultValue="MINOR">
                    {TYPES.map((x) => (
                      <option key={x} value={x}>
                        {ta(`findingType.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="fd-req" label={f("reference")}>
                  <Input id="fd-req" name="requirement" maxLength={200} />
                </Field>
              </div>
              <Field id="fd-desc" label={f("description")}>
                <Textarea
                  id="fd-desc"
                  name="description"
                  required
                  minLength={10}
                  maxLength={4000}
                />
              </Field>
              <Field id="fd-evidence" label={f("evidence")} help={ta("evidenceHelp")}>
                <Textarea id="fd-evidence" name="evidence" maxLength={4000} className="min-h-14" />
              </Field>
            </ActionForm>
          </ModalButton>
        ) : null
      }
    >
      {findings.length === 0 ? (
        <p className="text-sm text-slate-500">{ta("noFindings")}</p>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="audit-findings">
          {findings.map((x) => (
            <li key={x.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono font-semibold">{x.code}</span>{" "}
                  <Badge tone={TONE[x.type]}>{ta(`findingType.${x.type}`)}</Badge>
                  {x.requirement && (
                    <span className="ml-2 text-xs text-slate-500">{x.requirement}</span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  {x.capas.map((c) => (
                    <Link
                      key={c.id}
                      href={`/calidad/capa/${c.id}`}
                      className="text-brand-700 font-mono hover:underline"
                    >
                      {c.code}{" "}
                      <StatusBadge value={c.status} label={t(`quality.capa.status.${c.status}`)} />
                    </Link>
                  ))}
                  {x.needsCapa && x.capas.length === 0 && (
                    <Badge tone="danger">{ta("capaMissing")}</Badge>
                  )}
                  {x.needsCapa && canCreateCapa && (
                    <ModalButton
                      label={ta("createCapa")}
                      title={ta("createCapa")}
                      size="sm"
                      variant="secondary"
                    >
                      <ActionForm
                        id={`finding-capa-${x.code}`}
                        action={createCapaAction}
                        submitLabel={t("quality.capa.new")}
                      >
                        <input type="hidden" name="source" value={capaSourceFor(audit.type)} />
                        <input type="hidden" name="sourceReference" value={x.code} />
                        <CapaFormFields
                          users={users}
                          today={today}
                          fixedSource
                          defaults={{
                            title: `${x.code}: ${x.description.slice(0, 120)}`,
                            problemStatement: x.description,
                          }}
                        />
                      </ActionForm>
                    </ModalButton>
                  )}
                </span>
              </div>
              <p className="whitespace-pre-line text-slate-900">{x.description}</p>
              {x.evidence && (
                <p className="text-xs whitespace-pre-line text-slate-600">
                  {f("evidence")}: {x.evidence}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
