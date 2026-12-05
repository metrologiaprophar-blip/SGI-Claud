import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Input, Select, Textarea, Field } from "@/components/ui/field";
import {
  decideBatchAction,
  saveBatchReviewAction,
  submitBatchAction,
} from "@/features/batch-release/actions";
import { getBatchRecord } from "@/features/batch-release/service";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.batchRecord.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

const ANSWER_TONE = { OK: "success", NOT_OK: "danger", NA: "neutral" } as const;

export default async function BatchPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getBatchRecord(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tb = await getTranslations("production.batch");
  const format = await getFormatter();
  const [manage, qa] = await Promise.all([
    hasPermission(ctx, "PRODUCTION_MANAGE"),
    hasPermission(ctx, "QA_APPROVE"),
  ]);
  const editing = r.status === "IN_REVIEW" && manage;
  const f = (k: string) => tb(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.product.name} · {r.lot.lotNumber}
          </>
        }
        subtitle={t("nav.tools.batchRelease")}
        actions={
          <>
            <StatusBadge
              value={r.lot.status}
              label={`${f("lotStatus")}: ${t(`warehouse.lotStatus.${r.lot.status}`)}`}
            />
            <StatusBadge value={r.status} label={tb(`status.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {r.decisionComment && (
          <Alert tone={r.status === "RELEASED" ? "success" : "warning"}>{r.decisionComment}</Alert>
        )}
        {r.issues.blocking > 0 && r.status !== "RELEASED" && r.status !== "REJECTED" && (
          <Alert tone="error">
            {tb("openIssues")}{" "}
            {r.issues.oos.map((o) => (
              <Link
                key={o.id}
                href={`/calidad/oos-oot/${o.id}`}
                className="mr-2 font-mono underline"
              >
                {o.code}
              </Link>
            ))}
            {r.issues.deviations.map((d) => (
              <Link
                key={d.id}
                href={`/calidad/desviaciones/${d.id}`}
                className="mr-2 font-mono underline"
              >
                {d.code}
              </Link>
            ))}
          </Alert>
        )}
        <Section title={tb("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("product")}>
              <Link
                href={`/mas/productos-registros/${r.product.id}`}
                className="text-brand-700 hover:underline"
              >
                {r.product.code} · {r.product.name}
              </Link>
            </Detail>
            <Detail label={f("manufacturedAt")}>{date(r.manufacturedAt)}</Detail>
            <Detail label={f("expiryDate")}>{date(r.lot.expiryDate)}</Detail>
            <Detail label={f("batchSize")}>
              {r.batchSize} {r.unit}
            </Detail>
            <Detail label={f("theoreticalYield")}>
              {r.theoreticalYield} {r.unit}
            </Detail>
            <Detail label={f("actualYield")}>
              {r.actualYield === null ? "—" : `${r.actualYield} ${r.unit}`}
            </Detail>
            <Detail label={f("yield")}>
              {r.yield.pct === null ? "—" : `${r.yield.pct} %`}{" "}
              {r.yield.ok !== null && (
                <Badge
                  tone={r.yield.ok ? "success" : "danger"}
                >{`${r.yieldMin}–${r.yieldMax} %`}</Badge>
              )}
            </Detail>
            <Detail label={f("preparedBy")}>{r.preparedBy ?? "—"}</Detail>
            {r.decidedBy && (
              <Detail label={f("decidedBy")}>{`${r.decidedBy} · ${date(r.decidedAt)}`}</Detail>
            )}
          </dl>
        </Section>

        <Section title={tb("review")}>
          {editing ? (
            <ActionForm
              id="batch-review"
              action={saveBatchReviewAction}
              hidden={{ id: r.id }}
              submitLabel={tb("save")}
            >
              <Field id="br-yield" label={`${f("actualYield")} (${r.unit})`}>
                <Input
                  id="br-yield"
                  name="actualYield"
                  type="number"
                  step="any"
                  min={0}
                  defaultValue={r.actualYield ?? ""}
                  className="max-w-xs"
                />
              </Field>
              <table className="min-w-full text-sm" data-testid="batch-checklist">
                <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4">{f("item")}</th>
                    <th className="py-2 pr-4">{f("result")}</th>
                    <th className="py-2 pr-4">{f("comment")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {r.checklist.map((i) => (
                    <tr key={i.key}>
                      <td className="py-1.5 pr-4">{tb(`checklist.${i.key}`)}</td>
                      <td className="py-1.5 pr-4">
                        <Select
                          aria-label={tb(`checklist.${i.key}`)}
                          name={`r_${i.key}`}
                          defaultValue={i.result ?? ""}
                          className="w-36"
                        >
                          <option value="">—</option>
                          <option value="OK">{tb("answer.OK")}</option>
                          <option value="NOT_OK">{tb("answer.NOT_OK")}</option>
                          <option value="NA">{tb("answer.NA")}</option>
                        </Select>
                      </td>
                      <td className="py-1.5 pr-4">
                        <Input
                          aria-label={`${f("comment")} · ${tb(`checklist.${i.key}`)}`}
                          name={`c_${i.key}`}
                          maxLength={500}
                          defaultValue={i.comment ?? ""}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Field id="br-notes" label={f("notes")}>
                <Textarea
                  id="br-notes"
                  name="notes"
                  maxLength={4000}
                  defaultValue={r.notes ?? ""}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="batch-checklist">
              {r.checklist.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {tb(`checklist.${i.key}`)}
                    {i.comment && <span className="block text-xs text-slate-500">{i.comment}</span>}
                  </span>
                  {i.result ? (
                    <Badge tone={ANSWER_TONE[i.result]}>{tb(`answer.${i.result}`)}</Badge>
                  ) : (
                    <Badge>—</Badge>
                  )}
                </li>
              ))}
              {r.notes && <li className="py-2 text-slate-700">{r.notes}</li>}
            </ul>
          )}
        </Section>

        {editing && (
          <Section title={tb("submit")}>
            <ActionForm
              id="submit-batch"
              action={submitBatchAction}
              hidden={{ id: r.id }}
              submitLabel={tb("submit")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{tb("submitHelp")}</Alert>
            </ActionForm>
          </Section>
        )}

        {r.status === "PENDING_QA" && qa && r.preparedById !== ctx.actor.id && (
          <Section title={tb("decision")}>
            <ActionForm
              id="decide-batch"
              action={decideBatchAction}
              hidden={{ id: r.id }}
              signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
              decisions={[
                { value: "release", label: tb("release") },
                { value: "return", label: tb("return"), variant: "outline" },
                { value: "reject", label: tb("reject"), variant: "danger" },
              ]}
            >
              <Alert tone="info">{tb("decisionHelp")}</Alert>
              <Field id="bd-comment" label={f("comment")}>
                <Textarea id="bd-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
