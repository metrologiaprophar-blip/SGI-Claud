import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import { decideReceiptAction } from "@/features/warehouse/actions";
import { getReceipt } from "@/features/warehouse/receipts";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.receipt.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

export default async function ReceiptPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getReceipt(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const qa = await hasPermission(ctx, "QA_APPROVE");
  const f = (k: string) => tw(`receipt.fields.${k}`);
  const yn = (v: boolean | null) =>
    v === null ? tw("common.na") : v ? tw("common.yes") : tw("common.no");
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{r.code}</span>}
        subtitle={`${r.lot.product.code} · ${r.lot.product.name} · ${r.lot.lotNumber}`}
        actions={<StatusBadge value={r.status} label={tw(`receiptStatus.${r.status}`)} />}
      />
      <div className="space-y-6">
        <Section title={tw("receipt.fields.code")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("product")}>
              <Link
                href={`/mas/productos-registros/${r.lot.product.id}`}
                className="text-brand-700 hover:underline"
              >
                {r.lot.product.code} · {r.lot.product.name}
              </Link>
            </Detail>
            <Detail label={f("lotNumber")}>
              {r.lot.lotNumber}{" "}
              <StatusBadge value={r.lot.status} label={tw(`lotStatus.${r.lot.status}`)} />
            </Detail>
            <Detail label={f("expiryDate")}>{date(r.lot.expiryDate)}</Detail>
            <Detail label={f("quantity")}>
              {r.quantity} {r.unit}
            </Detail>
            <Detail label={f("source")}>{tw(`receiptSource.${r.source}`)}</Detail>
            <Detail label={f("supplier")}>{r.supplier ?? "—"}</Detail>
            <Detail label={f("receivedAt")}>{date(r.receivedAt)}</Detail>
            <Detail label={f("area")}>{r.area ? `${r.area.code} · ${r.area.name}` : "—"}</Detail>
            <Detail label={f("recordedBy")}>{r.recordedBy?.fullName ?? "—"}</Detail>
          </dl>
        </Section>
        <Section title={tw("receipt.checks")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("arrivalTemperature")}>
              {r.arrivalTemperature === null ? "—" : `${r.arrivalTemperature} °C`}
            </Detail>
            <Detail label={f("coldChainOk")}>{yn(r.coldChainOk)}</Detail>
            <Detail label={f("packagingOk")}>{yn(r.packagingOk)}</Detail>
            <Detail label={f("documentationOk")}>{yn(r.documentationOk)}</Detail>
            <Detail label={f("observations")}>{r.observations ?? "—"}</Detail>
          </dl>
        </Section>
        <Section title={tw("receipt.decide")}>
          {r.status !== "QUARANTINE" ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Detail label={f("decidedBy")}>
                {r.decidedBy?.fullName ?? "—"} {r.decidedAt && `· ${date(r.decidedAt)}`}
              </Detail>
              <Detail label={f("comment")}>{r.decisionComment ?? "—"}</Detail>
            </dl>
          ) : qa ? (
            <ActionForm
              id="decide-receipt"
              action={decideReceiptAction}
              hidden={{ id: r.id }}
              signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
              decisions={[
                { value: "release", label: tw("receipt.release") },
                { value: "reject", label: tw("receipt.reject"), variant: "danger" },
              ]}
            >
              <Alert tone="info">{tw("receipt.decideHelp")}</Alert>
              <Field id="rd-comment" label={f("comment")}>
                <Textarea id="rd-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>
        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
