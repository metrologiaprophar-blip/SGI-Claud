import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { sgiOptions } from "@/components/sgi/options";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { reportIncidentAction } from "@/features/hse/actions";
import { listIncidents } from "@/features/hse/ohs";
import { orgTimezone } from "@/features/quality/shared";
import { localDateTimeInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("incidents") };
}

const TYPES = [
  "ACCIDENT",
  "NEAR_MISS",
  "OCCUPATIONAL_DISEASE",
  "ENVIRONMENTAL",
  "EMERGENCY",
] as const;
const SEVERITIES = ["NONE", "FIRST_AID", "MEDICAL_TREATMENT", "LOST_TIME", "FATAL"] as const;

export default async function IncidentsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const ti = await getTranslations("hse.incident");
  const format = await getFormatter();
  const [rows, options, tz] = await Promise.all([
    listIncidents(ctx.db),
    sgiOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const now = localDateTimeInZone(tz);
  const f = (k: string) => ti(`fields.${k}`);
  const defaultProcess = options.processes.find((p) => p.label.startsWith("SSA "))?.id ?? "";
  return (
    <>
      <PageHeader
        title={t("nav.tools.incidents")}
        subtitle={t("nav.toolDescriptions.incidents")}
        actions={
          <ModalButton label={ti("new")} title={ti("new")}>
            <ActionForm id="report-incident" action={reportIncidentAction} submitLabel={ti("new")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="in-type" label={f("type")}>
                  <Select id="in-type" name="type" defaultValue="NEAR_MISS">
                    {TYPES.map((x) => (
                      <option key={x} value={x}>
                        {ti(`type.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="in-when" label={f("occurredAt")}>
                  <Input
                    id="in-when"
                    name="occurredAt"
                    type="datetime-local"
                    required
                    max={now}
                    defaultValue={now}
                  />
                </Field>
                <Field id="in-location" label={f("location")}>
                  <Input id="in-location" name="location" required minLength={2} maxLength={200} />
                </Field>
                <Field id="in-process" label={f("process")}>
                  <Select id="in-process" name="processId" required defaultValue={defaultProcess}>
                    <option value="" disabled>
                      —
                    </option>
                    {options.processes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="in-person" label={f("affectedPerson")}>
                  <Input id="in-person" name="affectedPerson" maxLength={200} />
                </Field>
                <Field id="in-severity" label={f("severity")}>
                  <Select id="in-severity" name="severity" defaultValue="NONE">
                    {SEVERITIES.map((x) => (
                      <option key={x} value={x}>
                        {ti(`severity.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="in-days" label={f("lostDays")}>
                  <Input id="in-days" name="lostDays" type="number" min={0} />
                </Field>
              </div>
              <Field id="in-desc" label={f("description")}>
                <Textarea
                  id="in-desc"
                  name="description"
                  required
                  minLength={10}
                  maxLength={4000}
                />
              </Field>
              <Field id="in-actions" label={f("immediateActions")}>
                <Textarea
                  id="in-actions"
                  name="immediateActions"
                  maxLength={2000}
                  className="min-h-12"
                />
              </Field>
            </ActionForm>
          </ModalButton>
        }
      />
      <SimpleTable
        testId="incidents-table"
        empty={ti("empty")}
        headers={[f("code"), f("occurredAt"), f("type"), f("location"), f("severity"), f("status")]}
        rows={rows.map((i) => ({
          key: i.id,
          cells: [
            <CodeLink key="c" href={`/ambiente-sst/incidentes-accidentes/${i.id}`} code={i.code} />,
            format.dateTime(i.occurredAt, { dateStyle: "short", timeStyle: "short" }),
            ti(`type.${i.type}`),
            i.location,
            ti(`severity.${i.severity}`),
            <StatusBadge key="s" value={i.status} label={ti(`status.${i.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
