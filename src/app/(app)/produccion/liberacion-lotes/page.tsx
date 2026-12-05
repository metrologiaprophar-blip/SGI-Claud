import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Select } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { productOptions } from "@/components/warehouse/options";
import { createBatchAction } from "@/features/batch-release/actions";
import { listBatchRecords } from "@/features/batch-release/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("batchRelease") };
}

export default async function BatchesPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tb = await getTranslations("production.batch");
  const format = await getFormatter();
  const [rows, canManage, products, tz] = await Promise.all([
    listBatchRecords(ctx.db),
    hasPermission(ctx, "PRODUCTION_MANAGE"),
    productOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tb(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.batchRelease")}
        subtitle={t("nav.toolDescriptions.batchRelease")}
        actions={
          canManage ? (
            <ModalButton label={tb("new")} title={tb("new")}>
              <ActionForm id="create-batch" action={createBatchAction} submitLabel={tb("new")}>
                <Field id="bt-product" label={f("product")}>
                  <Select id="bt-product" name="productId" required defaultValue="">
                    <option value="" disabled>
                      —
                    </option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="bt-lot" label={f("lotNumber")}>
                    <Input
                      id="bt-lot"
                      name="lotNumber"
                      required
                      maxLength={60}
                      className="uppercase"
                    />
                  </Field>
                  <Field id="bt-mfg" label={f("manufacturedAt")}>
                    <Input
                      id="bt-mfg"
                      name="manufacturedAt"
                      type="date"
                      required
                      max={today}
                      defaultValue={today}
                    />
                  </Field>
                  <Field id="bt-exp" label={f("expiryDate")}>
                    <Input id="bt-exp" name="expiryDate" type="date" required min={today} />
                  </Field>
                  <Field id="bt-size" label={f("batchSize")}>
                    <Input
                      id="bt-size"
                      name="batchSize"
                      type="number"
                      step="any"
                      min={0}
                      required
                    />
                  </Field>
                  <Field id="bt-unit" label={f("unit")}>
                    <Input id="bt-unit" name="unit" required maxLength={30} />
                  </Field>
                  <Field id="bt-theo" label={f("theoreticalYield")}>
                    <Input
                      id="bt-theo"
                      name="theoreticalYield"
                      type="number"
                      step="any"
                      min={0}
                      required
                    />
                  </Field>
                  <Field id="bt-min" label={f("yieldMin")}>
                    <Input id="bt-min" name="yieldMin" type="number" step="any" defaultValue={95} />
                  </Field>
                  <Field id="bt-max" label={f("yieldMax")}>
                    <Input
                      id="bt-max"
                      name="yieldMax"
                      type="number"
                      step="any"
                      defaultValue={102}
                    />
                  </Field>
                </div>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="batches-table"
        empty={tb("empty")}
        headers={[
          f("code"),
          f("product"),
          f("lotNumber"),
          f("manufacturedAt"),
          f("yield"),
          f("lotStatus"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/produccion/liberacion-lotes/${r.id}`} code={r.code} />,
            `${r.product.code} · ${r.product.name}`,
            <span key="l" className="font-mono">
              {r.lot.lotNumber}
            </span>,
            format.dateTime(r.manufacturedAt, { dateStyle: "medium" }),
            r.yield.pct === null ? "—" : `${r.yield.pct} %`,
            <StatusBadge
              key="ls"
              value={r.lot.status}
              label={t(`warehouse.lotStatus.${r.lot.status}`)}
            />,
            <StatusBadge key="s" value={r.status} label={tb(`status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
