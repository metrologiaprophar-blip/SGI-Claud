import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Select } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { lotOptions, userOptions, sensorOptions } from "@/components/warehouse/options";
import { createLabAction } from "@/features/lab-investigations/actions";
import { listLabInvestigations } from "@/features/lab-investigations/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("oos") };
}

export default async function LabInvestigationsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tl = await getTranslations("production.lab");
  const format = await getFormatter();
  const [rows, canManage, lots, users, equipment, tz] = await Promise.all([
    listLabInvestigations(ctx.db),
    hasPermission(ctx, "QC_MANAGE"),
    lotOptions(ctx.db),
    userOptions(ctx.db),
    sensorOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tl(`fields.${k}`);
  const spec = (lo: number | null, hi: number | null) =>
    lo !== null && hi !== null
      ? `${lo}–${hi}`
      : lo !== null
        ? `≥ ${lo}`
        : hi !== null
          ? `≤ ${hi}`
          : "—";
  return (
    <>
      <PageHeader
        title={t("nav.tools.oos")}
        subtitle={t("nav.toolDescriptions.oos")}
        actions={
          canManage ? (
            <ModalButton label={tl("new")} title={tl("new")}>
              <ActionForm id="create-lab" action={createLabAction} submitLabel={tl("new")}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="lb-type" label={f("type")}>
                    <Select id="lb-type" name="type" defaultValue="OOS">
                      <option value="OOS">{tl("type.OOS")}</option>
                      <option value="OOT">{tl("type.OOT")}</option>
                    </Select>
                  </Field>
                  <Field id="lb-lot" label={f("lot")}>
                    <Select id="lb-lot" name="lotId" defaultValue="">
                      <option value="">—</option>
                      {lots.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="lb-test" label={f("test")}>
                    <Input id="lb-test" name="test" required minLength={2} maxLength={200} />
                  </Field>
                  <Field id="lb-method" label={f("method")}>
                    <Input id="lb-method" name="method" maxLength={200} />
                  </Field>
                  <Field id="lb-spec" label={f("specification")}>
                    <Input id="lb-spec" name="specification" required maxLength={200} />
                  </Field>
                  <Field id="lb-sample" label={f("sampleRef")}>
                    <Input id="lb-sample" name="sampleRef" maxLength={100} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-4">
                  <Field id="lb-lo" label={f("lowerLimit")}>
                    <Input id="lb-lo" name="lowerLimit" type="number" step="any" />
                  </Field>
                  <Field id="lb-hi" label={f("upperLimit")}>
                    <Input id="lb-hi" name="upperLimit" type="number" step="any" />
                  </Field>
                  <Field id="lb-result" label={f("result")}>
                    <Input id="lb-result" name="result" type="number" step="any" required />
                  </Field>
                  <Field id="lb-unit" label={f("unit")}>
                    <Input id="lb-unit" name="unit" required maxLength={30} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="lb-analyst" label={f("analyst")}>
                    <Select id="lb-analyst" name="analystId" required defaultValue={ctx.actor.id}>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="lb-eq" label={f("equipment")}>
                    <Select id="lb-eq" name="equipmentId" defaultValue="">
                      <option value="">—</option>
                      {equipment.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.code} · {e.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="lb-date" label={f("detectedAt")}>
                    <Input
                      id="lb-date"
                      name="detectedAt"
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
      <SimpleTable
        testId="lab-table"
        empty={tl("empty")}
        headers={[
          f("code"),
          f("detectedAt"),
          f("test"),
          f("lot"),
          f("result"),
          f("specification"),
          f("status"),
        ]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/calidad/oos-oot/${r.id}`} code={r.code} />,
            format.dateTime(r.detectedAt, { dateStyle: "medium" }),
            r.test,
            r.lot ? (
              <span key="l" className="font-mono">
                {r.lot.lotNumber}
              </span>
            ) : (
              "—"
            ),
            <Badge key="r" tone={r.type === "OOS" ? "danger" : "warning"}>
              {r.result} {r.unit}
            </Badge>,
            `${r.specification} (${spec(r.lowerLimit, r.upperLimit)})`,
            <StatusBadge key="s" value={r.status} label={tl(`status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
