import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { cancelDrillAction, createDrillAction, recordDrillAction } from "@/features/hse/actions";
import { listDrills } from "@/features/hse/ohs";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("emergencies") };
}

const TYPES = [
  "FIRE",
  "EARTHQUAKE",
  "CHEMICAL_SPILL",
  "GAS_LEAK",
  "EVACUATION",
  "MEDICAL",
  "OTHER",
] as const;
const RESULTS = ["SATISFACTORY", "NEEDS_IMPROVEMENT", "UNSATISFACTORY"] as const;

export default async function DrillsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const td = await getTranslations("hse.drill");
  const format = await getFormatter();
  const [rows, canManage, options, tz] = await Promise.all([
    listDrills(ctx.db),
    hasPermission(ctx, "OHS_MANAGE"),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => td(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.emergencies")}
        subtitle={t("nav.toolDescriptions.emergencies")}
        actions={
          canManage ? (
            <ModalButton label={td("new")} title={td("new")}>
              <ActionForm id="create-drill" action={createDrillAction} submitLabel={td("new")}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="dr-type" label={f("type")}>
                    <Select id="dr-type" name="type" defaultValue="EVACUATION">
                      {TYPES.map((x) => (
                        <option key={x} value={x}>
                          {td(`type.${x}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="dr-area" label={f("area")}>
                    <Input id="dr-area" name="area" required minLength={2} maxLength={200} />
                  </Field>
                  <Field id="dr-date" label={f("plannedDate")}>
                    <Input
                      id="dr-date"
                      name="plannedDate"
                      type="date"
                      required
                      defaultValue={today}
                    />
                  </Field>
                  <Field id="dr-target" label={f("targetMinutes")}>
                    <Input id="dr-target" name="targetMinutes" type="number" step="any" min={0} />
                  </Field>
                </div>
                <Field id="dr-scenario" label={f("scenario")}>
                  <Textarea
                    id="dr-scenario"
                    name="scenario"
                    required
                    minLength={5}
                    maxLength={2000}
                    className="min-h-12"
                  />
                </Field>
                <Field id="dr-coord" label={f("coordinator")}>
                  <Select id="dr-coord" name="coordinatorId" required defaultValue={ctx.actor.id}>
                    {options.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="drills-table"
        empty={td("empty")}
        headers={[
          f("code"),
          f("plannedDate"),
          f("type"),
          f("scenario"),
          f("response"),
          f("result"),
          f("status"),
          "",
        ]}
        rows={rows.map((d) => ({
          key: d.id,
          cells: [
            <span key="c" className="font-mono font-semibold">
              {d.code}
            </span>,
            format.dateTime(d.executedAt ?? d.plannedDate, { dateStyle: "medium" }),
            td(`type.${d.type}`),
            <span key="s">
              {d.scenario}
              <span className="block text-xs text-slate-500">{d.area}</span>
              {d.improvements && (
                <span className="block text-xs text-amber-800">{d.improvements}</span>
              )}
            </span>,
            d.responseMinutes !== null
              ? `${d.responseMinutes} / ${d.targetMinutes ?? "—"} min`
              : "—",
            d.result ? (
              <StatusBadge key="r" value={d.result} label={td(`result.${d.result}`)} />
            ) : (
              "—"
            ),
            <StatusBadge key="st" value={d.status} label={td(`status.${d.status}`)} />,
            canManage && d.status === "PLANNED" ? (
              <span key="a" className="flex gap-1">
                <ModalButton
                  label={td("record")}
                  title={`${td("record")} · ${d.code}`}
                  size="sm"
                  variant="outline"
                >
                  <ActionForm
                    id={`record-drill-${d.code}`}
                    action={recordDrillAction}
                    hidden={{ id: d.id }}
                    submitLabel={td("record")}
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field id={`rd-${d.id}-date`} label={f("executedAt")}>
                        <Input
                          id={`rd-${d.id}-date`}
                          name="executedAt"
                          type="date"
                          required
                          max={today}
                          defaultValue={today}
                        />
                      </Field>
                      <Field id={`rd-${d.id}-part`} label={f("participants")}>
                        <Input
                          id={`rd-${d.id}-part`}
                          name="participants"
                          type="number"
                          min={1}
                          required
                        />
                      </Field>
                      <Field id={`rd-${d.id}-min`} label={f("responseMinutes")}>
                        <Input
                          id={`rd-${d.id}-min`}
                          name="responseMinutes"
                          type="number"
                          step="any"
                          min={0}
                        />
                      </Field>
                    </div>
                    <Field id={`rd-${d.id}-result`} label={f("result")}>
                      <Select id={`rd-${d.id}-result`} name="result" defaultValue="SATISFACTORY">
                        {RESULTS.map((r) => (
                          <option key={r} value={r}>
                            {td(`result.${r}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`rd-${d.id}-obs`} label={f("observations")}>
                      <Textarea
                        id={`rd-${d.id}-obs`}
                        name="observations"
                        required
                        minLength={5}
                        maxLength={4000}
                        className="min-h-12"
                      />
                    </Field>
                    <Field id={`rd-${d.id}-imp`} label={f("improvements")}>
                      <Textarea
                        id={`rd-${d.id}-imp`}
                        name="improvements"
                        maxLength={4000}
                        className="min-h-12"
                      />
                    </Field>
                  </ActionForm>
                </ModalButton>
                <ModalButton
                  label={td("cancel")}
                  title={`${td("cancel")} · ${d.code}`}
                  size="sm"
                  variant="ghost"
                >
                  <ActionForm
                    id={`cancel-drill-${d.code}`}
                    action={cancelDrillAction}
                    hidden={{ id: d.id }}
                    submitLabel={td("cancel")}
                  >
                    <Field id={`cd-${d.id}`} label={f("reason")}>
                      <Textarea
                        id={`cd-${d.id}`}
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                      />
                    </Field>
                  </ActionForm>
                </ModalButton>
              </span>
            ) : null,
          ],
        }))}
      />
    </>
  );
}
