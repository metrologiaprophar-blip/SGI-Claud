import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { productOptions } from "@/components/warehouse/options";
import { createComplaintAction } from "@/features/complaints/actions";
import { listComplaints } from "@/features/complaints/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("complaints") };
}

const CHANNELS = ["PHONE", "EMAIL", "VISIT", "SALES_REP", "AUTHORITY", "OTHER"] as const;
const CATEGORIES = [
  "QUALITY",
  "ADVERSE_EVENT",
  "PACKAGING",
  "DISTRIBUTION",
  "SUSPECTED_COUNTERFEIT",
  "OTHER",
] as const;

type Props = { searchParams: Promise<{ q?: string }> };

export default async function ComplaintsPage({ searchParams }: Props) {
  const { q } = await searchParams;
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tc = await getTranslations("complaints");
  const format = await getFormatter();
  const [rows, products, tz] = await Promise.all([
    listComplaints(ctx.db, { q }),
    productOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tc(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.complaints")}
        subtitle={t("nav.toolDescriptions.complaints")}
        actions={
          <ModalButton label={tc("new")} title={tc("new")}>
            <ActionForm
              id="create-complaint"
              action={createComplaintAction}
              submitLabel={tc("new")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="qj-date" label={f("receivedAt")}>
                  <Input
                    id="qj-date"
                    name="receivedAt"
                    type="date"
                    required
                    max={today}
                    defaultValue={today}
                  />
                </Field>
                <Field id="qj-channel" label={f("channel")}>
                  <Select id="qj-channel" name="channel" defaultValue="PHONE">
                    {CHANNELS.map((x) => (
                      <option key={x} value={x}>
                        {tc(`channel.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="qj-complainant" label={f("complainant")}>
                  <Input
                    id="qj-complainant"
                    name="complainant"
                    required
                    minLength={3}
                    maxLength={200}
                  />
                </Field>
                <Field id="qj-contact" label={f("contact")}>
                  <Input id="qj-contact" name="contact" maxLength={200} />
                </Field>
                <Field id="qj-product" label={f("product")}>
                  <Select id="qj-product" name="productId" defaultValue="">
                    <option value="">—</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="qj-lot" label={f("lotNumber")}>
                  <Input id="qj-lot" name="lotNumber" maxLength={60} className="uppercase" />
                </Field>
              </div>
              <Field id="qj-category" label={f("category")}>
                <Select id="qj-category" name="category" defaultValue="QUALITY">
                  {CATEGORIES.map((x) => (
                    <option key={x} value={x}>
                      {tc(`category.${x}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="qj-desc" label={f("description")}>
                <Textarea
                  id="qj-desc"
                  name="description"
                  required
                  minLength={10}
                  maxLength={4000}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="sampleReceived" className="size-4" />{" "}
                {f("sampleReceived")}
              </label>
            </ActionForm>
          </ModalButton>
        }
      />
      <form action="/calidad/quejas" method="get" className="mb-4 max-w-md" role="search">
        <label htmlFor="complaint-q" className="sr-only">
          {tc("search")}
        </label>
        <Input
          id="complaint-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder={tc("search")}
        />
      </form>
      <SimpleTable
        testId="complaints-table"
        empty={tc("empty")}
        headers={[
          f("code"),
          f("receivedAt"),
          f("complainant"),
          f("category"),
          f("lotNumber"),
          f("classification"),
          f("status"),
        ]}
        rows={rows.map((c) => ({
          key: c.id,
          cells: [
            <CodeLink key="c" href={`/calidad/quejas/${c.id}`} code={c.code} />,
            format.dateTime(c.receivedAt, { dateStyle: "medium" }),
            c.complainant,
            tc(`category.${c.category}`),
            c.lotNumber ?? "—",
            c.classification ? (
              <StatusBadge
                key="k"
                value={c.classification}
                label={t(`quality.classification.${c.classification}`)}
              />
            ) : (
              "—"
            ),
            <StatusBadge key="s" value={c.status} label={tc(`status.${c.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
