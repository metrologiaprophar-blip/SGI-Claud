import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { CodeLink } from "@/components/warehouse/code-link";
import { lotOptions } from "@/components/warehouse/options";
import { SimpleTable } from "@/components/warehouse/simple-table";
import { YesNoSelect } from "@/components/warehouse/yes-no-select";
import { orgTimezone } from "@/features/quality/shared";
import { createReturnAction } from "@/features/warehouse/actions";
import { listReturns } from "@/features/warehouse/returns";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("returns") };
}

export default async function ReturnsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("warehouse");
  const format = await getFormatter();
  const [rows, canManage, lots, tz] = await Promise.all([
    listReturns(ctx.db),
    hasPermission(ctx, "WAREHOUSE_MANAGE"),
    lotOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tw(`return.fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.returns")}
        subtitle={t("nav.toolDescriptions.returns")}
        actions={
          canManage ? (
            <ModalButton label={tw("return.new")} title={tw("return.new")}>
              <ActionForm
                id="create-return"
                action={createReturnAction}
                submitLabel={tw("return.new")}
              >
                <Field id="rt-customer" label={f("customer")}>
                  <Input id="rt-customer" name="customer" required minLength={3} maxLength={200} />
                </Field>
                <Field id="rt-lot" label={f("lot")}>
                  <Select id="rt-lot" name="lotId" required defaultValue="">
                    <option value="" disabled>
                      —
                    </option>
                    {lots.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="rt-qty" label={f("quantity")}>
                    <Input id="rt-qty" name="quantity" type="number" step="any" min={0} required />
                  </Field>
                  <Field id="rt-unit" label={f("unit")}>
                    <Input id="rt-unit" name="unit" required maxLength={30} />
                  </Field>
                  <Field id="rt-date" label={f("receivedAt")}>
                    <Input
                      id="rt-date"
                      name="receivedAt"
                      type="date"
                      required
                      max={today}
                      defaultValue={today}
                    />
                  </Field>
                </div>
                <Field id="rt-reason" label={f("reason")}>
                  <Textarea
                    id="rt-reason"
                    name="reason"
                    required
                    minLength={3}
                    maxLength={2000}
                    className="min-h-12"
                  />
                </Field>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" name="conditionOk" className="size-4" /> {f("conditionOk")}
                </label>
                <YesNoSelect id="rt-temp" name="temperatureOk" label={f("temperatureOk")} />
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="returns-table"
        empty={tw("return.empty")}
        headers={[
          f("code"),
          f("receivedAt"),
          f("customer"),
          f("lot"),
          f("quantity"),
          f("reason"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/almacen/devoluciones/${r.id}`} code={r.code} />,
            format.dateTime(r.receivedAt, { dateStyle: "medium" }),
            r.customer,
            <span key="l">
              <span className="font-mono">{r.lot.lotNumber}</span> · {r.lot.product.code}
            </span>,
            `${r.quantity} ${r.unit}`,
            <span key="r" className="line-clamp-2">
              {r.reason}
            </span>,
            <StatusBadge key="s" value={r.status} label={tw(`returnStatus.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
