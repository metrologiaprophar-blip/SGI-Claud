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
import { productOptions } from "@/components/warehouse/options";
import { createValidationAction } from "@/features/validations/actions";
import { listValidations } from "@/features/validations/service";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("validations") };
}

const TYPES = ["PROCESS", "CLEANING", "ANALYTICAL_METHOD", "COMPUTERIZED_SYSTEM"] as const;

export default async function ValidationsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tv = await getTranslations("production.validation");
  const format = await getFormatter();
  const [rows, canManage, options, products] = await Promise.all([
    listValidations(ctx.db),
    hasPermission(ctx, "VALIDATION_MANAGE"),
    sgiOptions(ctx.db),
    productOptions(ctx.db),
  ]);
  const f = (k: string) => tv(`fields.${k}`);
  const now = new Date();
  return (
    <>
      <PageHeader
        title={t("nav.tools.validations")}
        subtitle={t("nav.toolDescriptions.validations")}
        actions={
          canManage ? (
            <ModalButton label={tv("new")} title={tv("new")}>
              <ActionForm
                id="create-validation"
                action={createValidationAction}
                submitLabel={tv("new")}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="vl-type" label={f("type")}>
                    <Select id="vl-type" name="type" defaultValue="PROCESS">
                      {TYPES.map((x) => (
                        <option key={x} value={x}>
                          {tv(`type.${x}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="vl-process" label={f("process")}>
                    <Select id="vl-process" name="processId" required defaultValue="">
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
                </div>
                <Field id="vl-title" label={f("title")}>
                  <Input id="vl-title" name="title" required minLength={3} maxLength={200} />
                </Field>
                <Field id="vl-scope" label={f("scope")}>
                  <Textarea
                    id="vl-scope"
                    name="scope"
                    required
                    minLength={5}
                    maxLength={2000}
                    className="min-h-12"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="vl-product" label={f("product")}>
                    <Select id="vl-product" name="productId" defaultValue="">
                      <option value="">—</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="vl-system" label={f("systemOrEquipment")}>
                    <Input id="vl-system" name="systemOrEquipment" maxLength={200} />
                  </Field>
                  <Field id="vl-gamp" label={f("gampCategory")} help={tv("gampHelp")}>
                    <Select id="vl-gamp" name="gampCategory" defaultValue="">
                      <option value="">—</option>
                      {[1, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {tv("gampN", { n })}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="vl-protocol" label={f("protocolRef")}>
                    <Input id="vl-protocol" name="protocolRef" required maxLength={100} />
                  </Field>
                  <Field id="vl-months" label={f("revalidationMonths")}>
                    <Input
                      id="vl-months"
                      name="revalidationMonths"
                      type="number"
                      min={1}
                      max={120}
                    />
                  </Field>
                </div>
                <Field id="vl-criteria" label={f("acceptanceCriteria")}>
                  <Textarea
                    id="vl-criteria"
                    name="acceptanceCriteria"
                    required
                    minLength={5}
                    maxLength={4000}
                    className="min-h-14"
                  />
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="validations-table"
        empty={tv("empty")}
        headers={[
          f("code"),
          f("type"),
          f("title"),
          f("protocolRef"),
          f("revalidationDue"),
          f("status"),
        ]}
        rows={rows.map((v) => ({
          key: v.id,
          cells: [
            <CodeLink key="c" href={`/produccion/validaciones/${v.id}`} code={v.code} />,
            tv(`type.${v.type}`),
            v.title,
            v.protocolRef,
            v.revalidationDue ? (
              <span
                key="d"
                className={v.revalidationDue < now ? "font-semibold text-red-700" : undefined}
              >
                {format.dateTime(v.revalidationDue, { dateStyle: "medium" })}
              </span>
            ) : (
              "—"
            ),
            <StatusBadge key="s" value={v.status} label={tv(`status.${v.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
