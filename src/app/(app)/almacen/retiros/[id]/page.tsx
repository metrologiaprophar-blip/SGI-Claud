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
import { Field, Input, Textarea } from "@/components/ui/field";
import {
  closeRecallAction,
  notifyAuthorityAction,
  updateRecallLineAction,
} from "@/features/warehouse/actions";
import { getRecall } from "@/features/warehouse/recalls";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.recall.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

export default async function RecallPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getRecall(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const qa = await hasPermission(ctx, "QA_APPROVE");
  const open = r.status === "OPEN";
  const f = (k: string) => tw(`recall.fields.${k}`);
  const dt = (d: Date | null) =>
    d ? format.dateTime(d, { dateStyle: "medium", timeStyle: "short" }) : "—";

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{r.code}</span>}
        subtitle={`${r.lot.product.code} · ${r.lot.product.name} · ${r.lot.lotNumber}`}
        actions={
          <>
            <Badge tone={r.type === "REAL" ? "danger" : "brand"}>
              {tw(`recallType.${r.type}`)}
            </Badge>
            <StatusBadge value={r.status} label={tw(`recallStatus.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        <Section
          title={f("code")}
          actions={
            open && qa && r.type === "REAL" && !r.authorityNotifiedAt ? (
              <ActionForm
                id="notify-authority"
                action={notifyAuthorityAction}
                hidden={{ id: r.id }}
                submitLabel={tw("recall.notifyAuthority")}
              />
            ) : null
          }
        >
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("classification")}>{tw(`recallClass.${r.classification}`)}</Detail>
            <Detail label={f("coordinator")}>{r.coordinator?.fullName ?? "—"}</Detail>
            <Detail label={f("startedAt")}>{dt(r.startedAt)}</Detail>
            <Detail label={f("scopeMinutes")}>
              {r.scopeMinutes === null ? "—" : tw("common.minutes", { n: r.scopeMinutes })}
            </Detail>
            <Detail label={f("lot")}>
              {r.lot.lotNumber}{" "}
              <StatusBadge value={r.lot.status} label={tw(`lotStatus.${r.lot.status}`)} />
            </Detail>
            <Detail label={f("authorityNotifiedAt")}>
              {r.type === "REAL" ? dt(r.authorityNotifiedAt) : tw("common.na")}
            </Detail>
            <Detail label={f("recovery")}>
              {r.recovery.recovered} / {r.recovery.shipped} ({r.recovery.percent} %)
            </Detail>
            <Detail label={f("closedAt")}>{dt(r.closedAt)}</Detail>
            <Detail label={f("reason")}>{r.reason}</Detail>
            {r.conclusion && <Detail label={f("conclusion")}>{r.conclusion}</Detail>}
          </dl>
        </Section>

        <Section title={tw("recall.lines")}>
          {r.lines.length === 0 ? (
            <p className="text-sm text-slate-500">{tw("recall.noLines")}</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="recall-lines">
              {r.lines.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-wrap items-end justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">{l.customer}</p>
                    <p className="text-xs text-slate-500">
                      {f("shipment")}:{" "}
                      <Link
                        href={`/almacen/despacho-transporte/${l.shipmentLine.shipment.id}`}
                        className="text-brand-700 font-mono hover:underline"
                      >
                        {l.shipmentLine.shipment.code}
                      </Link>{" "}
                      · {f("shipped")}: {l.quantityShipped} {l.shipmentLine.unit}
                    </p>
                  </div>
                  {open && qa ? (
                    <ActionForm
                      id={`recall-line-${l.id}`}
                      action={updateRecallLineAction}
                      hidden={{ recallId: r.id, lineId: l.id }}
                      submitLabel={tw("recall.save")}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <label className="flex items-center gap-2 pb-2.5 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          name="notified"
                          defaultChecked={!!l.notifiedAt}
                          className="size-4"
                        />
                        {f("notified")}
                      </label>
                      <Field id={`rl-${l.id}`} label={f("recovered")}>
                        <Input
                          id={`rl-${l.id}`}
                          name="quantityRecovered"
                          type="number"
                          step="any"
                          min={0}
                          max={l.quantityShipped}
                          defaultValue={l.quantityRecovered}
                          className="w-28"
                        />
                      </Field>
                    </ActionForm>
                  ) : (
                    <p className="text-sm">
                      {f("notified")}: {l.notifiedAt ? dt(l.notifiedAt) : tw("common.no")} ·{" "}
                      {f("recovered")}: {l.quantityRecovered}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {open && qa && (
          <Section title={tw("recall.close")}>
            <ActionForm
              id="close-recall"
              action={closeRecallAction}
              hidden={{ id: r.id }}
              submitLabel={tw("recall.close")}
              signature={t("documents.meanings.VERIFIED")}
            >
              <Alert tone="info">{tw("recall.closeHelp")}</Alert>
              <Field id="rc-conclusion" label={f("conclusion")}>
                <Textarea
                  id="rc-conclusion"
                  name="conclusion"
                  required
                  minLength={10}
                  maxLength={4000}
                />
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
