import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SimpleTable } from "@/components/ui/simple-table";
import { answerParticipationAction, createParticipationAction } from "@/features/hse/actions";
import { listParticipation } from "@/features/hse/ohs";
import { orgTimezone } from "@/features/quality/shared";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("participation") };
}

const TYPES = ["COMMITTEE_MEETING", "CONSULTATION", "SAFETY_TALK", "SUGGESTION"] as const;

export default async function ParticipationPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tp = await getTranslations("hse.participation");
  const format = await getFormatter();
  const [rows, canManage, tz] = await Promise.all([
    listParticipation(ctx.db),
    hasPermission(ctx, "OHS_MANAGE"),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tp(`fields.${k}`);
  const types = canManage ? TYPES : (["SUGGESTION"] as const);
  return (
    <>
      <PageHeader
        title={t("nav.tools.participation")}
        subtitle={t("nav.toolDescriptions.participation")}
        actions={
          <ModalButton
            label={canManage ? tp("new") : tp("suggest")}
            title={canManage ? tp("new") : tp("suggest")}
          >
            <ActionForm
              id="create-participation"
              action={createParticipationAction}
              submitLabel={canManage ? tp("new") : tp("suggest")}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pp-type" label={f("type")}>
                  <Select id="pp-type" name="type" defaultValue={types[0]}>
                    {types.map((x) => (
                      <option key={x} value={x}>
                        {tp(`type.${x}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="pp-date" label={f("heldAt")}>
                  <Input
                    id="pp-date"
                    name="heldAt"
                    type="date"
                    required
                    max={today}
                    defaultValue={today}
                  />
                </Field>
              </div>
              <Field id="pp-title" label={f("title")}>
                <Input id="pp-title" name="title" required minLength={3} maxLength={200} />
              </Field>
              <Field id="pp-summary" label={f("summary")}>
                <Textarea id="pp-summary" name="summary" required minLength={5} maxLength={4000} />
              </Field>
              {canManage && (
                <>
                  <Field id="pp-participants" label={f("participants")}>
                    <Textarea
                      id="pp-participants"
                      name="participants"
                      maxLength={2000}
                      className="min-h-12"
                    />
                  </Field>
                  <Field id="pp-agreements" label={f("agreements")}>
                    <Textarea
                      id="pp-agreements"
                      name="agreements"
                      maxLength={4000}
                      className="min-h-12"
                    />
                  </Field>
                </>
              )}
            </ActionForm>
          </ModalButton>
        }
      />
      <SimpleTable
        testId="participation-table"
        empty={tp("empty")}
        headers={[f("code"), f("heldAt"), f("type"), f("title"), f("summary"), f("status"), ""]}
        rows={rows.map((p) => ({
          key: p.id,
          cells: [
            <span key="c" className="font-mono font-semibold">
              {p.code}
            </span>,
            format.dateTime(p.heldAt, { dateStyle: "medium" }),
            tp(`type.${p.type}`),
            p.title,
            <span key="s" className="whitespace-pre-line">
              {p.summary}
              {p.agreements && <span className="block text-xs text-slate-600">{p.agreements}</span>}
              {p.response && <span className="block text-xs text-emerald-800">{p.response}</span>}
            </span>,
            <StatusBadge key="st" value={p.status} label={tp(`status.${p.status}`)} />,
            canManage && p.status === "OPEN" ? (
              <ModalButton
                key="a"
                label={tp("answer")}
                title={`${tp("answer")} · ${p.code}`}
                size="sm"
                variant="outline"
              >
                <ActionForm
                  id={`answer-${p.code}`}
                  action={answerParticipationAction}
                  hidden={{ id: p.id }}
                  submitLabel={tp("answer")}
                >
                  <Field id={`an-${p.id}`} label={f("response")}>
                    <Textarea
                      id={`an-${p.id}`}
                      name="response"
                      required
                      minLength={5}
                      maxLength={4000}
                    />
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
