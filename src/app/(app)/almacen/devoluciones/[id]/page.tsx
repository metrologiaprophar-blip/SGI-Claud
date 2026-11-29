import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";
import { decideReturnAction } from "@/features/warehouse/actions";
import { getReturn } from "@/features/warehouse/returns";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.productReturn.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

export default async function ReturnPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getReturn(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const qa = await hasPermission(ctx, "QA_APPROVE");
  const f = (k: string) => tw(`return.fields.${k}`);
  const yn = (v: boolean | null) =>
    v === null ? tw("common.na") : v ? tw("common.yes") : tw("common.no");
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const pending = r.status === "QUARANTINE" || r.status === "INVESTIGATION";
  const decisions = (["RESTOCKED", "DESTROYED", "INVESTIGATION"] as const).filter(
    (d) => !(r.status === "INVESTIGATION" && d === "INVESTIGATION"),
  );

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{r.code}</span>}
        subtitle={`${r.customer} · ${r.lot.product.code} · ${r.lot.lotNumber}`}
        actions={<StatusBadge value={r.status} label={tw(`returnStatus.${r.status}`)} />}
      />
      <div className="space-y-6">
        <Section title={f("code")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("customer")}>{r.customer}</Detail>
            <Detail label={f("lot")}>
              {r.lot.lotNumber} · {r.lot.product.name}{" "}
              <StatusBadge value={r.lot.status} label={tw(`lotStatus.${r.lot.status}`)} />
            </Detail>
            <Detail label={f("quantity")}>
              {r.quantity} {r.unit}
            </Detail>
            <Detail label={f("receivedAt")}>{date(r.receivedAt)}</Detail>
            <Detail label={f("reason")}>{r.reason}</Detail>
            <Detail label={f("conditionOk")}>{yn(r.conditionOk)}</Detail>
            <Detail label={f("temperatureOk")}>{yn(r.temperatureOk)}</Detail>
            <Detail label={f("recordedBy")}>{r.recordedBy?.fullName ?? "—"}</Detail>
          </dl>
        </Section>
        <Section title={tw("return.decide")}>
          {r.decidedBy && (
            <dl className="mb-4 grid gap-4 text-sm sm:grid-cols-2">
              <Detail label={f("decidedBy")}>
                {r.decidedBy.fullName} {r.decidedAt && `· ${date(r.decidedAt)}`}
              </Detail>
              <Detail label={f("comment")}>{r.decisionComment ?? "—"}</Detail>
            </dl>
          )}
          {pending && qa ? (
            <ActionForm
              id="decide-return"
              action={decideReturnAction}
              hidden={{ id: r.id }}
              submitLabel={tw("return.decide")}
              signature={t("documents.meanings.APPROVED")}
            >
              <Alert tone="info">{tw("return.decideHelp")}</Alert>
              <Field id="rtd-decision" label={f("decision")}>
                <Select id="rtd-decision" name="decision" defaultValue={decisions[0]}>
                  {decisions.map((d) => (
                    <option key={d} value={d}>
                      {tw(`returnStatus.${d}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="rtd-comment" label={f("comment")}>
                <Textarea
                  id="rtd-comment"
                  name="comment"
                  required
                  minLength={3}
                  maxLength={2000}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          ) : (
            !r.decidedBy && <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>
        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
