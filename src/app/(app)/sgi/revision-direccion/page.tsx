import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { orgTimezone } from "@/features/quality/shared";
import { createReviewAction } from "@/features/reviews/actions";
import { listReviews } from "@/features/reviews/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("managementReview") };
}

export default async function ReviewsPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tr = await getTranslations("sgi.review");
  const format = await getFormatter();
  const [rows, canManage, tz] = await Promise.all([
    listReviews(ctx.db),
    hasPermission(ctx, "SGI_MANAGE"),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tr(`fields.${k}`);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  return (
    <>
      <PageHeader
        title={t("nav.tools.managementReview")}
        subtitle={t("nav.toolDescriptions.managementReview")}
        actions={
          canManage ? (
            <ModalButton label={tr("new")} title={tr("new")}>
              <ActionForm id="create-review" action={createReviewAction} submitLabel={tr("new")}>
                <Field id="rv-title" label={f("title")}>
                  <Input id="rv-title" name="title" required minLength={3} maxLength={200} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="rv-from" label={f("periodFrom")}>
                    <Input
                      id="rv-from"
                      name="periodFrom"
                      type="date"
                      required
                      defaultValue={`${today.slice(0, 4)}-01-01`}
                    />
                  </Field>
                  <Field id="rv-to" label={f("periodTo")}>
                    <Input id="rv-to" name="periodTo" type="date" required defaultValue={today} />
                  </Field>
                  <Field id="rv-meeting" label={f("meetingDate")}>
                    <Input
                      id="rv-meeting"
                      name="meetingDate"
                      type="date"
                      required
                      defaultValue={today}
                    />
                  </Field>
                </div>
                <Field id="rv-participants" label={f("participants")}>
                  <Textarea
                    id="rv-participants"
                    name="participants"
                    required
                    minLength={3}
                    maxLength={2000}
                    className="min-h-12"
                  />
                </Field>
              </ActionForm>
            </ModalButton>
          ) : null
        }
      />
      <SimpleTable
        testId="reviews-table"
        empty={tr("empty")}
        headers={[f("code"), f("title"), f("period"), f("meetingDate"), f("status")]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [
            <CodeLink key="c" href={`/sgi/revision-direccion/${r.id}`} code={r.code} />,
            r.title,
            `${date(r.periodFrom)} – ${date(r.periodTo)}`,
            date(r.meetingDate),
            <StatusBadge key="s" value={r.status} label={tr(`status.${r.status}`)} />,
          ],
        }))}
      />
    </>
  );
}
