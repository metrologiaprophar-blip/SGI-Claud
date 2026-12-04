import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Select } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { productOptions } from "@/components/warehouse/options";
import { createProductReviewAction } from "@/features/product-reviews/actions";
import { listProductReviews } from "@/features/product-reviews/service";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("apqr") };
}

export default async function ProductReviewsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const ta = await getTranslations("sgi.apqr");
  const [rows, qa, manage, products, tz] = await Promise.all([
    listProductReviews(ctx.db),
    hasPermission(ctx, "QA_APPROVE"),
    hasPermission(ctx, "SGI_MANAGE"),
    productOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const year = Number(todayInZone(tz).slice(0, 4));
  const f = (k: string) => ta(`fields.${k}`);
  return (
    <>
      <PageHeader
        title={t("nav.tools.apqr")}
        subtitle={t("nav.toolDescriptions.apqr")}
        actions={
          qa || manage ? (
            <ModalButton label={ta("new")} title={ta("new")}>
              <ActionForm
                id="create-apqr"
                action={createProductReviewAction}
                submitLabel={ta("new")}
              >
                <Field id="ap-product" label={f("product")}>
                  <Select id="ap-product" name="productId" required defaultValue="">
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
                <Field id="ap-year" label={f("year")}>
                  <Input
                    id="ap-year"
                    name="year"
                    type="number"
                    min={2000}
                    max={year}
                    required
                    defaultValue={year}
                  />
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="apqr-table"
        empty={ta("empty")}
        headers={[f("code"), f("product"), f("year"), f("status")]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/calidad/revision-anual-producto/${r.id}`} code={r.code} />,
            r.product ? `${r.product.code} · ${r.product.name}` : "—",
            r.year,
            <StatusBadge key="s" value={r.status} label={t(`sgi.review.status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
