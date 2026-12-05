import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { CapaFormFields } from "@/components/quality/capa-form-fields";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section, Stepper } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";
import { createCapaAction } from "@/features/capa/actions";
import { listAssignableUsers } from "@/features/documents/service";
import { closeLabAction, phase1Action, phase2Action } from "@/features/lab-investigations/actions";
import { getLabInvestigation } from "@/features/lab-investigations/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.labInvestigation.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

const STEP = { PHASE_I: 0, PHASE_II: 1, PENDING_QA: 2, CLOSED: 4 } as const;

export default async function LabInvestigationPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getLabInvestigation(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tl = await getTranslations("production.lab");
  const format = await getFormatter();
  const [qc, qa, users, processes, tz] = await Promise.all([
    hasPermission(ctx, "QC_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
    listAssignableUsers(ctx.db),
    ctx.db.process.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
    orgTimezone(ctx),
  ]);
  const canWork = qc || r.analystId === ctx.actor.id;
  const f = (k: string) => tl(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const defaultProcess = processes.find((p) => p.code === "CC")?.id ?? processes[0]?.id ?? "";
  const steps = ["phase1", "phase2", "qa", "closed"].map((k) => tl(`steps.${k}`));
  const yn = (v: boolean | null) =>
    v === null ? "—" : v ? t("warehouse.common.yes") : t("warehouse.common.no");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.test}
          </>
        }
        subtitle={tl(`type.${r.type}`)}
        actions={<StatusBadge value={r.status} label={tl(`status.${r.status}`)} />}
      />
      <Stepper steps={steps} current={STEP[r.status]} label={tl("stepsLabel")} />
      <div className="mt-6 space-y-6">
        {r.type === "OOS" && r.lot && r.status !== "CLOSED" && (
          <Alert tone="warning">{tl("lotBlocked", { lot: r.lot.lotNumber })}</Alert>
        )}
        <Section title={tl("result")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("result")}>{`${r.result} ${r.unit}`}</Detail>
            <Detail label={f("specification")}>{r.specification}</Detail>
            <Detail label={f("limits")}>{`${r.lowerLimit ?? "—"} … ${r.upperLimit ?? "—"}`}</Detail>
            <Detail label={f("detectedAt")}>{date(r.detectedAt)}</Detail>
            <Detail label={f("lot")}>
              {r.lot ? `${r.lot.lotNumber} · ${t(`warehouse.lotStatus.${r.lot.status}`)}` : "—"}
            </Detail>
            <Detail label={f("product")}>
              {r.product ? `${r.product.code} · ${r.product.name}` : "—"}
            </Detail>
            <Detail label={f("method")}>{r.method ?? "—"}</Detail>
            <Detail label={f("analyst")}>{r.analyst ?? "—"}</Detail>
            <Detail label={f("equipment")}>
              {r.equipment ? (
                <Link
                  href={`/metrologia/equipos/${r.equipment.id}`}
                  className="text-brand-700 hover:underline"
                >
                  {r.equipment.code}
                </Link>
              ) : (
                "—"
              )}
            </Detail>
            <Detail label={f("sampleRef")}>{r.sampleRef ?? "—"}</Detail>
            <Detail label={f("deviation")}>
              {r.deviation ? (
                <Link
                  href={`/calidad/desviaciones/${r.deviation.id}`}
                  className="text-brand-700 font-mono hover:underline"
                >
                  {r.deviation.code}
                </Link>
              ) : (
                "—"
              )}
            </Detail>
          </dl>
        </Section>

        <Section title={tl("steps.phase1")}>
          {r.status === "PHASE_I" && canWork ? (
            <ActionForm
              id="lab-phase1"
              action={phase1Action}
              hidden={{ id: r.id }}
              submitLabel={tl("completePhase1")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{tl("phase1Help")}</Alert>
              <Field id="p1-findings" label={f("phase1Findings")}>
                <Textarea
                  id="p1-findings"
                  name="findings"
                  required
                  minLength={10}
                  maxLength={8000}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="p1-error" label={f("labError")}>
                  <Select id="p1-error" name="labError" defaultValue="no">
                    <option value="no">{t("warehouse.common.no")}</option>
                    <option value="yes">{t("warehouse.common.yes")}</option>
                  </Select>
                </Field>
                {r.type === "OOS" && (
                  <Field id="p1-process" label={f("process")} help={tl("processHelp")}>
                    <Select id="p1-process" name="processId" defaultValue={defaultProcess}>
                      {processes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
              <Field id="p1-retest" label={f("retestResults")}>
                <Textarea
                  id="p1-retest"
                  name="retestResults"
                  maxLength={4000}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          ) : (
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Detail label={f("phase1Findings")}>{r.phase1Findings ?? "—"}</Detail>
              <Detail label={f("labError")}>{yn(r.labError)}</Detail>
              <Detail label={f("retestResults")}>{r.retestResults ?? "—"}</Detail>
            </dl>
          )}
        </Section>

        {!r.labError && r.status !== "PHASE_I" && (
          <Section title={tl("steps.phase2")}>
            {r.status === "PHASE_II" && canWork ? (
              <ActionForm
                id="lab-phase2"
                action={phase2Action}
                hidden={{ id: r.id }}
                submitLabel={tl("completePhase2")}
                signature={t("documents.meanings.AUTHORED")}
              >
                <Field id="p2-findings" label={f("phase2Findings")}>
                  <Textarea
                    id="p2-findings"
                    name="findings"
                    required
                    minLength={10}
                    maxLength={8000}
                  />
                </Field>
                <Field id="p2-root" label={f("rootCause")}>
                  <Textarea
                    id="p2-root"
                    name="rootCause"
                    required
                    minLength={5}
                    maxLength={4000}
                    className="min-h-12"
                  />
                </Field>
                <Field id="p2-conclusion" label={f("conclusion")}>
                  <Select id="p2-conclusion" name="conclusion" defaultValue="CONFIRMED">
                    {(["CONFIRMED", "INVALIDATED", "INCONCLUSIVE"] as const).map((c) => (
                      <option key={c} value={c}>
                        {tl(`conclusion.${c}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </ActionForm>
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <Detail label={f("phase2Findings")}>{r.phase2Findings ?? "—"}</Detail>
                <Detail label={f("rootCause")}>{r.rootCause ?? "—"}</Detail>
              </dl>
            )}
          </Section>
        )}

        {(r.status === "PENDING_QA" || r.status === "CLOSED") && (
          <Section
            title={tl("steps.qa")}
            actions={
              qa && r.status === "PENDING_QA" && r.capas.length === 0 ? (
                <ModalButton
                  label={tl("createCapa")}
                  title={tl("createCapa")}
                  size="sm"
                  variant="secondary"
                >
                  <ActionForm
                    id="lab-capa"
                    action={createCapaAction}
                    submitLabel={t("quality.capa.new")}
                  >
                    <input type="hidden" name="source" value="OOS" />
                    <input type="hidden" name="sourceReference" value={r.code} />
                    <CapaFormFields
                      users={users}
                      today={todayInZone(tz)}
                      fixedSource
                      defaults={{
                        title: `${r.code}: ${r.test}`,
                        problemStatement: `${r.test}: ${r.result} ${r.unit} (${r.specification}).`,
                        rootCause: r.rootCause,
                      }}
                    />
                  </ActionForm>
                </ModalButton>
              ) : null
            }
          >
            <dl className="mb-4 grid gap-4 text-sm sm:grid-cols-3">
              <Detail label={f("conclusion")}>
                {r.conclusion ? tl(`conclusion.${r.conclusion}`) : "—"}
              </Detail>
              <Detail label={f("submittedBy")}>{r.submittedBy ?? "—"}</Detail>
              {r.closedBy && (
                <Detail label={f("closedBy")}>{`${r.closedBy} · ${date(r.closedAt)}`}</Detail>
              )}
              {r.closeComment && <Detail label={f("comment")}>{r.closeComment}</Detail>}
              {r.capas.length > 0 && (
                <Detail label="CAPA">
                  {r.capas.map((c) => (
                    <Link
                      key={c.id}
                      href={`/calidad/capa/${c.id}`}
                      className="text-brand-700 mr-2 font-mono hover:underline"
                    >
                      {c.code}
                    </Link>
                  ))}
                </Detail>
              )}
            </dl>
            {r.status === "PENDING_QA" &&
              qa &&
              r.submittedById !== ctx.actor.id &&
              r.analystId !== ctx.actor.id && (
                <ActionForm
                  id="close-lab"
                  action={closeLabAction}
                  hidden={{ id: r.id }}
                  signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
                  decisions={[
                    { value: "approve", label: tl("approve") },
                    { value: "return", label: tl("return"), variant: "outline" },
                  ]}
                >
                  <Alert tone="info">{tl("closeHelp")}</Alert>
                  <Field id="cl-comment" label={f("comment")}>
                    <Textarea
                      id="cl-comment"
                      name="comment"
                      maxLength={2000}
                      className="min-h-12"
                    />
                  </Field>
                </ActionForm>
              )}
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
