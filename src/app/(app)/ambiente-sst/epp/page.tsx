import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { Section } from "@/components/quality/stepper";
import { sgiOptions } from "@/components/sgi/options";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import {
  acknowledgePpeAction,
  createPpeItemAction,
  deliverPpeAction,
} from "@/features/hse/actions";
import { listPpeDeliveries, listPpeItems } from "@/features/hse/ohs";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("ppe") };
}

const CATEGORIES = [
  "HEAD",
  "EYES_FACE",
  "HEARING",
  "RESPIRATORY",
  "HANDS",
  "FEET",
  "BODY",
  "FALL",
] as const;

export default async function PpePage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tp = await getTranslations("hse.ppe");
  const format = await getFormatter();
  const canManage = await hasPermission(ctx, "OHS_MANAGE");
  const [items, deliveries, mine, options, tz] = await Promise.all([
    listPpeItems(ctx.db),
    canManage ? listPpeDeliveries(ctx.db) : Promise.resolve([]),
    listPpeDeliveries(ctx.db, { userId: ctx.actor.id }),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tp(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const now = new Date();
  const pending = mine.filter((d) => !d.acknowledgedAt);
  return (
    <>
      <PageHeader
        title={t("nav.tools.ppe")}
        subtitle={t("nav.toolDescriptions.ppe")}
        actions={
          canManage ? (
            <>
              <ModalButton label={tp("newItem")} title={tp("newItem")} variant="outline">
                <ActionForm
                  id="create-ppe-item"
                  action={createPpeItemAction}
                  submitLabel={tp("newItem")}
                >
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field id="pi-code" label={f("code")}>
                      <Input
                        id="pi-code"
                        name="code"
                        required
                        maxLength={40}
                        className="uppercase"
                      />
                    </Field>
                    <Field id="pi-name" label={f("name")} className="sm:col-span-2">
                      <Input id="pi-name" name="name" required minLength={3} maxLength={200} />
                    </Field>
                    <Field id="pi-cat" label={f("category")}>
                      <Select id="pi-cat" name="category" defaultValue="HANDS">
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {tp(`category.${c}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="pi-std" label={f("standardRef")}>
                      <Input id="pi-std" name="standardRef" maxLength={100} />
                    </Field>
                    <Field id="pi-months" label={f("replacementMonths")}>
                      <Input
                        id="pi-months"
                        name="replacementMonths"
                        type="number"
                        min={1}
                        max={120}
                      />
                    </Field>
                  </div>
                </ActionForm>
              </ModalButton>
              <ModalButton label={tp("deliver")} title={tp("deliver")}>
                <ActionForm id="deliver-ppe" action={deliverPpeAction} submitLabel={tp("deliver")}>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field id="dp-item" label={f("item")} className="sm:col-span-3">
                      <Select id="dp-item" name="itemId" required defaultValue="">
                        <option value="" disabled>
                          —
                        </option>
                        {items
                          .filter((i) => i.active)
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.code} · {i.name}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <Field id="dp-qty" label={f("quantity")}>
                      <Input
                        id="dp-qty"
                        name="quantity"
                        type="number"
                        min={1}
                        required
                        defaultValue={1}
                      />
                    </Field>
                    <Field id="dp-size" label={f("size")}>
                      <Input id="dp-size" name="size" maxLength={20} />
                    </Field>
                    <Field id="dp-date" label={f("deliveredAt")}>
                      <Input
                        id="dp-date"
                        name="deliveredAt"
                        type="date"
                        required
                        max={today}
                        defaultValue={today}
                      />
                    </Field>
                  </div>
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-slate-700">
                      {f("people")}
                    </legend>
                    <div className="grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                      {options.users.map((u) => (
                        <label
                          key={u.id}
                          className="flex items-center gap-2 text-sm text-slate-700"
                        >
                          <input type="checkbox" name="userIds" value={u.id} className="size-4" />{" "}
                          {u.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </ActionForm>
              </ModalButton>
            </>
          ) : null
        }
      />
      <div className="space-y-6">
        <Section title={tp("mine")}>
          {mine.length === 0 ? (
            <p className="text-sm text-slate-500">{tp("noneMine")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="my-ppe">
              {mine.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono">{d.item.code}</span> {d.item.name} · {d.quantity}
                    {d.size ? ` · ${d.size}` : ""} · {date(d.deliveredAt)}
                    {d.replacementDue && (
                      <span
                        className={`block text-xs ${d.replacementDue < now ? "text-red-700" : "text-slate-500"}`}
                      >
                        {f("replacementDue")}: {date(d.replacementDue)}
                      </span>
                    )}
                  </span>
                  {d.acknowledgedAt ? (
                    <Badge tone="success">{tp("acknowledged")}</Badge>
                  ) : (
                    <ModalButton
                      label={tp("acknowledge")}
                      title={`${tp("acknowledge")} · ${d.item.name}`}
                      size="sm"
                    >
                      <ActionForm
                        id={`ack-ppe-${d.id}`}
                        action={acknowledgePpeAction}
                        hidden={{ id: d.id }}
                        submitLabel={tp("acknowledge")}
                        signature={t("documents.meanings.READ")}
                      >
                        <p className="text-sm text-slate-600">{tp("acknowledgeHelp")}</p>
                      </ActionForm>
                    </ModalButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          {pending.length > 0 && (
            <p className="mt-2 text-xs text-amber-800">
              {tp("pendingCount", { n: pending.length })}
            </p>
          )}
        </Section>

        <section>
          <h2 className="mb-3 text-base font-semibold text-slate-900">{tp("catalog")}</h2>
          <SimpleTable
            testId="ppe-items"
            empty={tp("emptyItems")}
            headers={[
              f("code"),
              f("name"),
              f("category"),
              f("standardRef"),
              f("replacementMonths"),
              f("deliveries"),
            ]}
            rows={items.map((i) => ({
              key: i.id,
              cells: [
                <span key="c" className="font-mono font-semibold">
                  {i.code}
                </span>,
                i.name,
                tp(`category.${i.category}`),
                i.standardRef ?? "—",
                i.replacementMonths ?? "—",
                i._count.deliveries,
              ],
            }))}
          />
        </section>

        {canManage && (
          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900">{tp("deliveries")}</h2>
            <SimpleTable
              testId="ppe-deliveries"
              empty={tp("emptyDeliveries")}
              headers={[
                f("deliveredAt"),
                f("person"),
                f("item"),
                f("quantity"),
                f("replacementDue"),
                f("acknowledgedAt"),
              ]}
              rows={deliveries.map((d) => ({
                key: d.id,
                cells: [
                  date(d.deliveredAt),
                  d.user ?? "—",
                  `${d.item.code} · ${d.item.name}`,
                  `${d.quantity}${d.size ? ` · ${d.size}` : ""}`,
                  d.replacementDue ? (
                    <span
                      key="r"
                      className={d.replacementDue < now ? "font-semibold text-red-700" : undefined}
                    >
                      {date(d.replacementDue)}
                    </span>
                  ) : (
                    "—"
                  ),
                  d.acknowledgedAt ? (
                    <Badge key="a" tone="success">
                      {date(d.acknowledgedAt)}
                    </Badge>
                  ) : (
                    <Badge key="a" tone="warning">
                      {tp("pending")}
                    </Badge>
                  ),
                ],
              }))}
            />
          </section>
        )}
      </div>
    </>
  );
}
