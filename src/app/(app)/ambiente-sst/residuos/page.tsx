import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { createWasteAction, deliverWasteAction } from "@/features/hse/actions";
import { listWaste, REGULATED_WASTE, wasteTotals } from "@/features/hse/environment";
import { orgTimezone } from "@/features/quality/shared";
import { startOfDayInZone, todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("waste") };
}

const CATEGORIES = ["HAZARDOUS", "PHARMACEUTICAL", "BIOLOGICAL", "RECYCLABLE", "COMMON"] as const;
const DISPOSALS = [
  "INCINERATION",
  "TREATMENT",
  "RECYCLING",
  "LANDFILL",
  "RETURN_TO_SUPPLIER",
] as const;

export default async function WastePage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tw = await getTranslations("hse.waste");
  const format = await getFormatter();
  const tz = await orgTimezone(ctx);
  const today = todayInZone(tz);
  const year = today.slice(0, 4);
  const [rows, canManage, totals, managers] = await Promise.all([
    listWaste(ctx.db),
    hasPermission(ctx, "ENV_MANAGE"),
    wasteTotals(
      ctx.db,
      startOfDayInZone(`${year}-01-01`, tz),
      startOfDayInZone(`${Number(year) + 1}-01-01`, tz),
    ),
    ctx.db.partner.findMany({
      where: { type: "SERVICE", status: { in: ["APPROVED", "CONDITIONAL"] } },
      orderBy: { code: "asc" },
    }),
  ]);
  const f = (k: string) => tw(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.waste")}
        subtitle={t("nav.toolDescriptions.waste")}
        actions={
          canManage ? (
            <ModalButton label={tw("new")} title={tw("new")}>
              <ActionForm id="create-waste" action={createWasteAction} submitLabel={tw("new")}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="ws-category" label={f("category")}>
                    <Select id="ws-category" name="category" defaultValue="HAZARDOUS">
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {tw(`category.${c}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="ws-source" label={f("source")}>
                    <Input id="ws-source" name="source" required minLength={2} maxLength={200} />
                  </Field>
                </div>
                <Field id="ws-desc" label={f("description")}>
                  <Input id="ws-desc" name="description" required minLength={3} maxLength={300} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="ws-qty" label={f("quantity")}>
                    <Input id="ws-qty" name="quantity" type="number" step="any" min={0} required />
                  </Field>
                  <Field id="ws-unit" label={f("unit")}>
                    <Input id="ws-unit" name="unit" required maxLength={20} defaultValue="kg" />
                  </Field>
                  <Field id="ws-date" label={f("generatedAt")}>
                    <Input
                      id="ws-date"
                      name="generatedAt"
                      type="date"
                      required
                      max={today}
                      defaultValue={today}
                    />
                  </Field>
                </div>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      {totals.length > 0 && (
        <Card className="mb-6 p-5">
          <h2 className="mb-3 font-semibold text-slate-900">{tw("totals", { year })}</h2>
          <ul
            className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5"
            data-testid="waste-totals"
          >
            {totals.map((x) => (
              <li key={`${x.category}-${x.unit}`} className="rounded-lg bg-slate-50 p-3">
                <span className="block text-xs text-slate-500">{tw(`category.${x.category}`)}</span>
                <span className="font-semibold">
                  {format.number(x.quantity)} {x.unit}
                </span>
                {x.stored > 0 && (
                  <span className="block text-xs text-amber-700">
                    {tw("storedQty", { qty: format.number(x.stored) })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <SimpleTable
        testId="waste-table"
        empty={tw("empty")}
        headers={[
          f("code"),
          f("generatedAt"),
          f("category"),
          f("description"),
          f("quantity"),
          f("disposal"),
          f("manifestNumber"),
          f("status"),
          "",
        ]}
        rows={rows.map((w) => ({
          key: w.id,
          cells: [
            <span key="c" className="font-mono font-semibold">
              {w.code}
            </span>,
            format.dateTime(w.generatedAt, { dateStyle: "medium" }),
            tw(`category.${w.category}`),
            <span key="d">
              {w.description}
              <span className="block text-xs text-slate-500">{w.source}</span>
            </span>,
            `${w.quantity} ${w.unit}`,
            w.disposal ? tw(`disposal.${w.disposal}`) : "—",
            w.manifestNumber ?? "—",
            <StatusBadge key="s" value={w.status} label={tw(`status.${w.status}`)} />,
            canManage && w.status === "STORED" ? (
              <ModalButton
                key="x"
                label={tw("deliver")}
                title={`${tw("deliver")} · ${w.code}`}
                size="sm"
                variant="outline"
              >
                <ActionForm
                  id={`deliver-${w.code}`}
                  action={deliverWasteAction}
                  hidden={{ id: w.id }}
                  submitLabel={tw("deliver")}
                >
                  {REGULATED_WASTE.includes(w.category) && (
                    <p className="text-sm text-amber-800">{tw("regulatedHelp")}</p>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id={`dl-${w.id}-date`} label={f("deliveredAt")}>
                      <Input
                        id={`dl-${w.id}-date`}
                        name="deliveredAt"
                        type="date"
                        required
                        max={today}
                        defaultValue={today}
                      />
                    </Field>
                    <Field id={`dl-${w.id}-disp`} label={f("disposal")}>
                      <Select id={`dl-${w.id}-disp`} name="disposal" defaultValue="INCINERATION">
                        {DISPOSALS.map((d) => (
                          <option key={d} value={d}>
                            {tw(`disposal.${d}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`dl-${w.id}-mgr`} label={f("manager")}>
                      <Select id={`dl-${w.id}-mgr`} name="managerId" defaultValue="">
                        <option value="">—</option>
                        {managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.code} · {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`dl-${w.id}-man`} label={f("manifestNumber")}>
                      <Input id={`dl-${w.id}-man`} name="manifestNumber" maxLength={60} />
                    </Field>
                  </div>
                  <Field id={`dl-${w.id}-cert`} label={f("certificate")}>
                    <Input id={`dl-${w.id}-cert`} name="certificate" maxLength={100} />
                  </Field>
                </ActionForm>
              </ModalButton>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
