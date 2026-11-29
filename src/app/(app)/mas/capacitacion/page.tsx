import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ModalButton } from "@/components/forms/modal-button";
import { StatusBadge } from "@/components/quality/status-badge";
import { Section } from "@/components/quality/stepper";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/card";
import { CodeLink } from "@/components/ui/code-link";
import { SimpleTable } from "@/components/ui/simple-table";
import { CourseForm } from "@/components/training/course-form";
import { trainingOptions } from "@/components/training/options";
import { SessionForm } from "@/components/training/session-form";
import { orgTimezone } from "@/features/quality/shared";
import { listCourses, listSessions, trainingMatrix } from "@/features/training/service";
import { todayInZone } from "@/lib/dates";
import { getServiceContext } from "@/server/action";
import { hasPermission } from "@/server/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav.tools");
  return { title: t("training") };
}

/** Capacitación: sesiones (plan y registros), cursos y acceso a la matriz; "mi capacitación" para todos. */
export default async function TrainingPage() {
  const ctx = await getServiceContext();
  const t = await getTranslations();
  const tt = await getTranslations("training");
  const format = await getFormatter();
  const [sessions, courses, canManage, options, tz, mine] = await Promise.all([
    listSessions(ctx.db),
    listCourses(ctx.db),
    hasPermission(ctx, "TRAINING_MANAGE"),
    trainingOptions(ctx.db),
    orgTimezone(ctx),
    trainingMatrix(ctx.db, { userId: ctx.actor.id }),
  ]);
  const f = (k: string) => tt(`fields.${k}`);
  const date = (d: Date | null) => (d ? format.dateTime(d, { dateStyle: "medium" }) : "—");
  return (
    <>
      <PageHeader
        title={t("nav.tools.training")}
        subtitle={t("nav.toolDescriptions.training")}
        actions={
          <>
            <Link
              href="/mas/capacitacion/matriz"
              className="text-brand-700 self-center text-sm font-medium hover:underline"
            >
              {tt("matrix")}
            </Link>
            {canManage && (
              <>
                <ModalButton label={tt("newCourse")} title={tt("newCourse")} variant="outline">
                  <CourseForm documents={options.documents} />
                </ModalButton>
                <ModalButton label={tt("newSession")} title={tt("newSession")}>
                  <SessionForm
                    courses={options.courses}
                    users={options.users}
                    today={todayInZone(tz)}
                  />
                </ModalButton>
              </>
            )}
          </>
        }
      />
      <div className="space-y-6">
        {mine.courses.length > 0 && (
          <Section title={tt("mine")}>
            <ul className="flex flex-wrap gap-2 text-sm" data-testid="my-training">
              {mine.courses.map((c) => {
                const cell = mine.cells.get(`${ctx.actor.id}:${c.id}`);
                return (
                  <li
                    key={c.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <span className="font-mono text-xs">{c.code}</span> {c.title}
                    {cell && (
                      <StatusBadge value={cell.status} label={tt(`cellStatus.${cell.status}`)} />
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>
        )}
        <section>
          <h2 className="mb-3 text-base font-semibold text-slate-900">{tt("sessions")}</h2>
          <SimpleTable
            testId="sessions-table"
            empty={tt("sessionsEmpty")}
            headers={[
              f("code"),
              f("plannedDate"),
              f("course"),
              f("durationHours"),
              f("participants"),
              f("status"),
            ]}
            rows={sessions.map((s) => ({
              key: s.id,
              cells: [
                <CodeLink key="c" href={`/mas/capacitacion/sesiones/${s.id}`} code={s.code} />,
                date(s.heldAt ?? s.plannedDate),
                `${s.course.code} · ${s.course.title}`,
                s.durationHours,
                s._count.attendances,
                <StatusBadge key="s" value={s.status} label={tt(`sessionStatus.${s.status}`)} />,
              ],
            }))}
          />
        </section>
        <section>
          <h2 className="mb-3 text-base font-semibold text-slate-900">{tt("courses")}</h2>
          <SimpleTable
            testId="courses-table"
            empty={tt("coursesEmpty")}
            headers={[
              f("code"),
              f("title"),
              f("type"),
              f("validityMonths"),
              f("passScore"),
              f("required"),
            ]}
            rows={courses.map((c) => ({
              key: c.id,
              cells: [
                <CodeLink key="c" href={`/mas/capacitacion/cursos/${c.id}`} code={c.code} />,
                <span key="t">
                  {c.title}
                  {!c.active && <Badge className="ml-2">{tt("inactive")}</Badge>}
                </span>,
                tt(`type.${c.type}`),
                c.validityMonths ?? "—",
                c.passScore ?? "—",
                c._count.requirements,
              ],
            }))}
          />
        </section>
      </div>
    </>
  );
}
