import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { SnapshotView } from "@/components/sgi/snapshot-view";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import {
  cancelProductReviewAction,
  decideProductReviewAction,
  refreshProductReviewAction,
  saveProductReviewAction,
  submitProductReviewAction,
} from "@/features/product-reviews/actions";
import { getProductReview } from "@/features/product-reviews/service";
import { APQR_SECTIONS } from "@/features/reviews/sections";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const r = await ctx.db.productReview.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: r?.code };
}

const GROUPS = ["lots", "receipts", "shippedQuantity", "complaints", "returns", "recalls"];

export default async function ProductReviewPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const r = await getProductReview(ctx.db, id);
  if (!r) notFound();
  const t = await getTranslations();
  const ta = await getTranslations("sgi.apqr");
  const format = await getFormatter();
  const [qa, manage] = await Promise.all([
    hasPermission(ctx, "QA_APPROVE"),
    hasPermission(ctx, "SGI_MANAGE"),
  ]);
  const editing = r.status === "IN_PREPARATION" && (qa || manage);
  const f = (k: string) => ta(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{r.code}</span> · {r.product?.name ?? "—"} · {r.year}
          </>
        }
        subtitle={t("nav.tools.apqr")}
        actions={
          <>
            {editing && (
              <ModalButton label={ta("cancel")} title={ta("cancel")} variant="outline">
                <ActionForm
                  id="cancel-apqr"
                  action={cancelProductReviewAction}
                  hidden={{ id: r.id }}
                  submitLabel={ta("cancel")}
                >
                  <Field id="ac-reason" label={f("reason")}>
                    <Textarea
                      id="ac-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={r.status} label={t(`sgi.review.status.${r.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        {r.returnComment && r.status === "IN_PREPARATION" && (
          <Alert tone="warning">{r.returnComment}</Alert>
        )}
        {r.cancelReason && <Alert tone="warning">{r.cancelReason}</Alert>}
        <Section title={ta("data")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("product")}>
              {r.product ? (
                <Link
                  href={`/mas/productos-registros/${r.product.id}`}
                  className="text-brand-700 hover:underline"
                >
                  {r.product.code} · {r.product.name}
                </Link>
              ) : (
                "—"
              )}
            </Detail>
            <Detail label={f("registration")}>{r.product?.sanitaryRegistration ?? "—"}</Detail>
            <Detail label={f("preparedBy")}>{r.preparedBy ?? "—"}</Detail>
            <Detail label={f("approvedBy")}>
              {r.approvedBy ? `${r.approvedBy} · ${date(r.approvedAt)}` : "—"}
            </Detail>
          </dl>
        </Section>

        <Section
          title={ta("snapshotTitle")}
          actions={
            editing ? (
              <ActionForm
                id="refresh-apqr"
                action={refreshProductReviewAction}
                hidden={{ id: r.id }}
                submitLabel={ta("refresh")}
              />
            ) : null
          }
        >
          {r.snapshot ? (
            <>
              <SnapshotView snapshot={r.snapshot} ns="sgi.apqr.snapshot" groups={GROUPS} />
              {r.snapshot.complaints.codes.length > 0 && (
                <p className="mt-3 text-xs text-slate-600">
                  {ta("complaintCodes")}: {r.snapshot.complaints.codes.join(", ")}
                </p>
              )}
              {r.snapshot.recalls.length > 0 && (
                <p className="mt-1 text-xs text-slate-600">
                  {ta("recallCodes")}: {r.snapshot.recalls.map((x) => x.code).join(", ")}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-500">{t("common.none")}</p>
          )}
        </Section>

        <Section title={ta("sectionsTitle")}>
          {editing ? (
            <ActionForm
              id="save-apqr"
              action={saveProductReviewAction}
              hidden={{ id: r.id }}
              submitLabel={ta("save")}
            >
              <div className="grid gap-4 lg:grid-cols-2">
                {APQR_SECTIONS.map((k) => (
                  <Field key={k} id={`s-${k}`} label={ta(`section.${k}`)}>
                    <Textarea
                      id={`s-${k}`}
                      name={`s_${k}`}
                      maxLength={8000}
                      defaultValue={r.sections[k] ?? ""}
                      className="min-h-20"
                    />
                  </Field>
                ))}
              </div>
            </ActionForm>
          ) : (
            <dl className="grid gap-4 text-sm lg:grid-cols-2">
              {APQR_SECTIONS.map((k) => (
                <Detail key={k} label={ta(`section.${k}`)}>
                  {r.sections[k] ?? "—"}
                </Detail>
              ))}
            </dl>
          )}
        </Section>

        {editing && (
          <Section title={ta("submit")}>
            <ActionForm
              id="submit-apqr"
              action={submitProductReviewAction}
              hidden={{ id: r.id }}
              submitLabel={ta("submit")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{ta("submitHelp")}</Alert>
            </ActionForm>
          </Section>
        )}

        {r.status === "PENDING_APPROVAL" && qa && r.preparedById !== ctx.actor.id && (
          <Section title={ta("decision")}>
            <ActionForm
              id="decide-apqr"
              action={decideProductReviewAction}
              hidden={{ id: r.id }}
              signature={`${t("documents.meanings.APPROVED")} / ${t("documents.meanings.REJECTED")}`}
              decisions={[
                { value: "approve", label: ta("approve") },
                { value: "return", label: ta("return"), variant: "outline" },
              ]}
            >
              <Field id="ad-comment" label={f("comment")}>
                <Textarea id="ad-comment" name="comment" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={r.signatures} />
        </Section>
      </div>
    </>
  );
}
