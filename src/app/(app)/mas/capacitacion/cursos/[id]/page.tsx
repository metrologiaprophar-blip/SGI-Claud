import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Detail, Section } from "@/components/quality/stepper";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { Field, Input, Textarea } from "@/components/ui/field";
import { CourseForm } from "@/components/training/course-form";
import { trainingOptions } from "@/components/training/options";
import { SessionForm } from "@/components/training/session-form";
import { orgTimezone } from "@/features/quality/shared";
import { assignCourseAction, unassignCourseAction } from "@/features/training/actions";
import { getCourse } from "@/features/training/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const ctx = await getServiceContext();
  const c = await ctx.db.trainingCourse.findUnique({
    where: { id: (await params).id },
    select: { code: true },
  });
  return { title: c?.code };
}

export default async function CoursePage({ params }: Params) {
  const { id } = await params;
  const ctx = await getServiceContext();
  const c = await getCourse(ctx.db, id);
  if (!c) notFound();
  const tt = await getTranslations("training");
  const format = await getFormatter();
  const [canManage, options, tz] = await Promise.all([
    hasPermission(ctx, "TRAINING_MANAGE"),
    trainingOptions(ctx.db),
    orgTimezone(ctx),
  ]);
  const today = todayInZone(tz);
  const f = (k: string) => tt(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  const assigned = new Set(c.requirements.map((r) => r.userId));
  const available = options.users.filter((u) => !assigned.has(u.id));

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="font-mono">{c.code}</span> · {c.title}
          </>
        }
        subtitle={tt(`type.${c.type}`)}
        actions={
          canManage ? (
            <>
              <ModalButton label={tt("editCourse")} title={tt("editCourse")} variant="outline">
                <CourseForm course={c} documents={options.documents} />
              </ModalButton>
              {c.active && (
                <ModalButton label={tt("newSession")} title={tt("newSession")}>
                  <SessionForm
                    courses={options.courses}
                    users={options.users}
                    today={today}
                    fixedCourseId={c.id}
                  />
                </ModalButton>
              )}
            </>
          ) : null
        }
      />
      <div className="space-y-6">
        <Section title={tt("courseData")}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={f("validityMonths")}>{c.validityMonths ?? "—"}</Detail>
            <Detail label={f("passScore")}>{c.passScore ?? "—"}</Detail>
            <Detail label={f("document")}>
              {c.document ? (
                <Link
                  href={`/documentos/doc/${c.document.id}`}
                  className="text-brand-700 hover:underline"
                >
                  {c.document.code} · {c.document.title}
                </Link>
              ) : (
                "—"
              )}
            </Detail>
            <Detail label={f("description")}>{c.description ?? "—"}</Detail>
          </dl>
        </Section>

        <Section
          title={tt("required")}
          actions={
            canManage && c.active && available.length > 0 ? (
              <ModalButton label={tt("assign")} title={tt("assign")} size="sm" variant="outline">
                <ActionForm
                  id="assign-course"
                  action={assignCourseAction}
                  hidden={{ id: c.id }}
                  submitLabel={tt("assign")}
                >
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-slate-700">
                      {f("people")}
                    </legend>
                    <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
                      {available.map((u) => (
                        <label
                          key={u.id}
                          className="flex items-center gap-2 text-sm text-slate-700"
                        >
                          <input type="checkbox" name="userIds" value={u.id} className="size-4" />{" "}
                          {u.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <Field id="as-due" label={f("dueDate")}>
                    <Input id="as-due" name="dueDate" type="date" min={today} />
                  </Field>
                </ActionForm>
              </ModalButton>
            ) : null
          }
        >
          {c.requirements.length === 0 ? (
            <p className="text-sm text-slate-500">{tt("noRequired")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm" data-testid="course-requirements">
              {c.requirements.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {r.user?.fullName ?? "—"}
                    {r.dueDate && (
                      <span className="ml-2 text-xs text-slate-500">
                        {f("dueDate")}: {date(r.dueDate)}
                      </span>
                    )}
                    {r.validUntil && (
                      <span className="ml-2 text-xs text-slate-500">
                        {f("validUntil")}: {date(r.validUntil)}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    <StatusBadge value={r.status} label={tt(`cellStatus.${r.status}`)} />
                    {canManage && (
                      <ModalButton
                        label={tt("unassign")}
                        title={tt("unassign")}
                        size="sm"
                        variant="ghost"
                      >
                        <ActionForm
                          id={`unassign-${r.id}`}
                          action={unassignCourseAction}
                          hidden={{ id: c.id, requirementId: r.id }}
                          submitLabel={tt("unassign")}
                        >
                          <Field id={`ua-${r.id}`} label={f("reason")}>
                            <Textarea
                              id={`ua-${r.id}`}
                              name="reason"
                              required
                              minLength={3}
                              maxLength={1000}
                            />
                          </Field>
                        </ActionForm>
                      </ModalButton>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={tt("sessions")}>
          {c.sessions.length === 0 ? (
            <p className="text-sm text-slate-500">{tt("sessionsEmpty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {c.sessions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    <CodeLink href={`/mas/capacitacion/sesiones/${s.id}`} code={s.code} />{" "}
                    {date(s.heldAt ?? s.plannedDate)}
                  </span>
                  <StatusBadge value={s.status} label={tt(`sessionStatus.${s.status}`)} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
