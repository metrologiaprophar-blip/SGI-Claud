import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { SignaturesTable } from "@/components/quality/signatures-table";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { trainingOptions } from "@/components/training/options";
import { orgTimezone } from "@/features/quality/shared";
import { cancelSessionAction, completeSessionAction } from "@/features/training/actions";
import { getSession } from "@/features/training/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const s = await ctx.db.trainingSession.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: s?.code };
}

export default async function SessionPage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const s = await getSession(ctx.db, id);
  if (!s) notFound();
  const t = await getTranslations();
  const tt = await getTranslations("training");
  const format = await getFormatter();
  const [manage, options, tz] = await Promise.all([
    hasPermission(ctx, "TRAINING_MANAGE"),
    trainingOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tt(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const canComplete = s.status === "PLANNED" && (manage || s.trainerId === ctx.actor.id);
  const required = new Set(s.requiredUserIds);
  // Personas requeridas primero; el resto puede añadirse como participante.
  const candidates = [...options.users].sort(
    (a, b) => Number(required.has(b.id)) - Number(required.has(a.id)),
  );

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{s.code}</span>}
        subtitle={`${s.course.code} · ${s.course.title}`}
        actions={
          <>
            {s.status === "PLANNED" && manage && (
              <ModalButton
                label={tt("cancelSession")}
                title={tt("cancelSession")}
                variant="outline"
              >
                <ActionForm
                  id="cancel-session"
                  action={cancelSessionAction}
                  hidden={{ id: s.id }}
                  submitLabel={tt("cancelSession")}
                >
                  <Field id="cs-reason" label={f("reason")}>
                    <Textarea
                      id="cs-reason"
                      name="reason"
                      required
                      minLength={3}
                      maxLength={1000}
                    />
                  </Field>
                </ActionForm>
              </ModalButton>
            )}
            <StatusBadge value={s.status} label={tt(`sessionStatus.${s.status}`)} />
          </>
        }
      />
      <div className="space-y-6">
        <Section title={tt("sessionData")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("course")}>
              <Link
                href={`/mas/capacitacion/cursos/${s.course.id}`}
                className="text-brand-700 hover:underline"
              >
                {s.course.code} · {s.course.title}
              </Link>
            </Detail>
            <Detail label={f("plannedDate")}>{date(s.plannedDate)}</Detail>
            <Detail label={f("heldAt")}>{date(s.heldAt)}</Detail>
            <Detail label={f("durationHours")}>{s.durationHours}</Detail>
            <Detail label={f("trainer")}>{s.trainer?.fullName ?? s.externalTrainer ?? "—"}</Detail>
            <Detail label={f("location")}>{s.location ?? "—"}</Detail>
            <Detail label={f("passScore")}>{s.course.passScore ?? "—"}</Detail>
            {s.notes && <Detail label={f("notes")}>{s.notes}</Detail>}
          </dl>
        </Section>

        {canComplete ? (
          <Section title={tt("complete")}>
            <ActionForm
              id="complete-session"
              action={completeSessionAction}
              hidden={{ id: s.id }}
              submitLabel={tt("complete")}
              signature={t("documents.meanings.AUTHORED")}
            >
              <Alert tone="info">{tt("completeHelp")}</Alert>
              <Field id="cs-held" label={f("heldAt")}>
                <Input
                  id="cs-held"
                  name="heldAt"
                  type="date"
                  required
                  max={today}
                  defaultValue={today}
                />
              </Field>
              <table className="min-w-full text-sm" data-testid="attendance-form">
                <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4">{f("person")}</th>
                    <th className="py-2 pr-4">{f("attendance")}</th>
                    <th className="py-2 pr-4">{f("score")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidates.map((u) => (
                    <tr key={u.id}>
                      <td className="py-1.5 pr-4">
                        <input type="hidden" name="candidate" value={u.id} />
                        {u.label}
                        {required.has(u.id) && (
                          <Badge tone="brand" className="ml-2">
                            {tt("requiredBadge")}
                          </Badge>
                        )}
                      </td>
                      <td className="py-1.5 pr-4">
                        <Select
                          aria-label={`${f("attendance")} · ${u.label}`}
                          name={`status_${u.id}`}
                          defaultValue={required.has(u.id) ? "attended" : ""}
                          className="w-40"
                        >
                          <option value="">{tt("attendance.none")}</option>
                          <option value="attended">{tt("attendance.attended")}</option>
                          <option value="absent">{tt("attendance.absent")}</option>
                        </Select>
                      </td>
                      <td className="py-1.5 pr-4">
                        <Input
                          aria-label={`${f("score")} · ${u.label}`}
                          name={`score_${u.id}`}
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          className="w-24"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Field id="cs-notes" label={f("notes")}>
                <Textarea id="cs-notes" name="notes" maxLength={2000} className="min-h-12" />
              </Field>
            </ActionForm>
          </Section>
        ) : (
          <Section title={f("participants")}>
            {s.attendances.length === 0 ? (
              <p className="text-sm text-slate-500">{t("common.none")}</p>
            ) : (
              <table className="min-w-full text-sm" data-testid="attendances">
                <thead className="text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4">{f("person")}</th>
                    <th className="py-2 pr-4">{f("attendance")}</th>
                    <th className="py-2 pr-4">{f("score")}</th>
                    <th className="py-2 pr-4">{f("passed")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {s.attendances.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-4">{a.user?.fullName ?? "—"}</td>
                      <td className="py-2 pr-4">
                        {a.attended ? tt("attendance.attended") : tt("attendance.absent")}
                      </td>
                      <td className="py-2 pr-4">{a.score ?? "—"}</td>
                      <td className="py-2 pr-4">
                        <Badge tone={a.passed ? "success" : "danger"}>
                          {a.passed ? t("warehouse.common.yes") : t("warehouse.common.no")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        )}

        <Section title={t("quality.common.signatures")}>
          <SignaturesTable signatures={s.signatures} />
        </Section>
      </div>
    </>
  );
}
