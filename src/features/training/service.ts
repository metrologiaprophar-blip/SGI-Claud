import { Prisma, type TrainingType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import {
  nextCode,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { attendancePassed, trainingStatus, type TrainingCellStatus } from "./rules";

export const COURSE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
const COURSE = "TrainingCourse";
const SESSION = "TrainingSession";

// ───────────────────────────── Cursos ─────────────────────────────

export function listCourses(db: TenantDb, filter: { active?: boolean } = {}) {
  return db.trainingCourse.findMany({
    where: { active: filter.active },
    include: { _count: { select: { requirements: true, sessions: true } } },
    orderBy: { code: "asc" },
  });
}

export async function getCourse(db: TenantDb, id: string) {
  const course = await db.trainingCourse.findUnique({
    where: { id },
    include: {
      requirements: true,
      sessions: { orderBy: { plannedDate: "desc" } },
    },
  });
  if (!course) return null;
  const [users, document] = await Promise.all([
    db.user.findMany({
      where: { id: { in: course.requirements.map((r) => r.userId) } },
      select: { id: true, fullName: true, jobTitle: true },
    }),
    course.documentId
      ? db.document.findUnique({
          where: { id: course.documentId },
          select: { id: true, code: true, title: true },
        })
      : null,
  ]);
  const passed = await lastPassedByUser(db, [course.id]);
  const requirements = course.requirements
    .map((r) => ({
      ...r,
      user: users.find((u) => u.id === r.userId) ?? null,
      ...trainingStatus(course, passed.get(`${course.id}:${r.userId}`) ?? null, r.dueDate),
    }))
    .sort((a, b) => (a.user?.fullName ?? "").localeCompare(b.user?.fullName ?? ""));
  return { ...course, requirements, document };
}

export type CourseInput = {
  code: string;
  title: string;
  type: TrainingType;
  description?: string | null;
  documentId?: string | null;
  validityMonths?: number | null;
  passScore?: number | null;
};

async function normalizeCourse(ctx: ServiceContext, input: Omit<CourseInput, "code">) {
  if (input.documentId && !(await ctx.db.document.findUnique({ where: { id: input.documentId } })))
    throw new ServiceError("not_found");
  const validityMonths = input.validityMonths ?? null;
  const passScore = input.passScore ?? null;
  if (
    validityMonths !== null &&
    (!Number.isInteger(validityMonths) || validityMonths < 1 || validityMonths > 120)
  )
    throw new ServiceError("validation");
  if (passScore !== null && (!Number.isFinite(passScore) || passScore < 0 || passScore > 100))
    throw new ServiceError("validation");
  return {
    title: requireText(input.title),
    type: input.type,
    description: input.description?.trim() || null,
    documentId: input.documentId || null,
    validityMonths,
    passScore,
  };
}

export async function createCourse(ctx: ServiceContext, input: CourseInput) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const code = input.code.trim().toUpperCase();
  if (!COURSE_CODE_PATTERN.test(code)) throw new ServiceError("invalid_course_code");
  const data = await normalizeCourse(ctx, input);
  try {
    return await ctx.db.$transaction(async (tx) => {
      const course = await tx.trainingCourse.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "training.course_create",
          entityType: COURSE,
          entityId: course.id,
          after: { code, ...data },
        },
        tx,
      );
      return course;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("course_code_taken");
    throw e;
  }
}

export async function updateCourse(
  ctx: ServiceContext,
  id: string,
  input: Omit<CourseInput, "code"> & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const current = await ctx.db.trainingCourse.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeCourse(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.trainingCourse.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "training.course_update",
        entityType: COURSE,
        entityId: id,
        before: changes.before,
        after: changes.after,
        reason: text,
      },
      tx,
    );
    return updated;
  });
}

// ───────────────────────────── Matriz ─────────────────────────────

/** Asigna el curso como requisito a varias personas (las ya asignadas se ignoran). */
export async function assignCourse(
  ctx: ServiceContext,
  courseId: string,
  input: { userIds: string[]; dueDate?: string | null },
) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const course = await ctx.db.trainingCourse.findUnique({ where: { id: courseId } });
  if (!course || !course.active) throw new ServiceError("not_found");
  const userIds = [...new Set(input.userIds.filter(Boolean))];
  if (userIds.length === 0) throw new ServiceError("users_required");
  for (const u of userIds) await requireActiveUser(ctx.db, u);
  const dueDate = input.dueDate ? await parseDay(ctx, input.dueDate, { notPast: true }) : null;
  const existing = new Set(
    (
      await ctx.db.trainingRequirement.findMany({ where: { courseId, userId: { in: userIds } } })
    ).map((r) => r.userId),
  );
  const added = userIds.filter((u) => !existing.has(u));
  return ctx.db.$transaction(async (tx) => {
    for (const userId of added) {
      await tx.trainingRequirement.create({
        data: {
          organizationId: ctx.actor.organizationId,
          courseId,
          userId,
          dueDate,
          assignedById: ctx.actor.id,
        },
      });
    }
    await logAudit(
      {
        ...auditBase(ctx),
        action: "training.assign",
        entityType: COURSE,
        entityId: courseId,
        after: { users: added, dueDate },
      },
      tx,
    );
    return { added: added.length, skipped: userIds.length - added.length };
  });
}

/** Quita un requisito de la matriz (cambio de puesto); queda auditado con motivo. */
export async function unassignCourse(ctx: ServiceContext, requirementId: string, reason: string) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const req = await ctx.db.trainingRequirement.findUnique({ where: { id: requirementId } });
  if (!req) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    await tx.trainingRequirement.delete({ where: { id: requirementId } });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "training.unassign",
        entityType: COURSE,
        entityId: req.courseId,
        before: { userId: req.userId, dueDate: req.dueDate },
        reason: text,
      },
      tx,
    );
  });
}

/** Fecha de la última sesión aprobada por curso y persona ("courseId:userId" → fecha). */
async function lastPassedByUser(db: TenantDb, courseIds?: string[], userIds?: string[]) {
  const rows = await db.trainingAttendance.findMany({
    where: {
      passed: true,
      userId: userIds ? { in: userIds } : undefined,
      session: { status: "COMPLETED", courseId: courseIds ? { in: courseIds } : undefined },
    },
    select: { userId: true, session: { select: { courseId: true, heldAt: true } } },
  });
  const map = new Map<string, Date>();
  for (const r of rows) {
    if (!r.session.heldAt) continue;
    const key = `${r.session.courseId}:${r.userId}`;
    const prev = map.get(key);
    if (!prev || prev < r.session.heldAt) map.set(key, r.session.heldAt);
  }
  return map;
}

export type MatrixCell = {
  requirementId: string;
  status: TrainingCellStatus;
  validUntil: Date | null;
};

/** Matriz personas × cursos requeridos con su estado y el % de cumplimiento. */
export async function trainingMatrix(db: TenantDb, filter: { userId?: string } = {}) {
  const requirements = await db.trainingRequirement.findMany({
    where: { userId: filter.userId, course: { active: true } },
    include: { course: { select: { id: true, code: true, title: true, validityMonths: true } } },
  });
  const userIds = [...new Set(requirements.map((r) => r.userId))];
  const [users, passed] = await Promise.all([
    db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true, jobTitle: true, status: true },
      orderBy: { fullName: "asc" },
    }),
    lastPassedByUser(db, undefined, userIds),
  ]);
  const courses = [...new Map(requirements.map((r) => [r.course.id, r.course])).values()].sort(
    (a, b) => a.code.localeCompare(b.code),
  );
  const cells = new Map<string, MatrixCell>();
  for (const r of requirements) {
    const st = trainingStatus(r.course, passed.get(`${r.courseId}:${r.userId}`) ?? null, r.dueDate);
    cells.set(`${r.userId}:${r.courseId}`, { requirementId: r.id, ...st });
  }
  const values = [...cells.values()];
  const ok = values.filter((c) => c.status === "CURRENT" || c.status === "EXPIRING").length;
  return {
    users: users.filter((u) => u.status === "ACTIVE"),
    courses,
    cells,
    compliance: values.length ? Math.round((ok / values.length) * 1000) / 10 : null,
    counts: {
      overdue: values.filter((c) => c.status === "OVERDUE" || c.status === "EXPIRED").length,
      expiring: values.filter((c) => c.status === "EXPIRING").length,
      pending: values.filter((c) => c.status === "PENDING").length,
    },
  };
}

// ───────────────────────────── Sesiones ─────────────────────────────

export function listSessions(db: TenantDb) {
  return db.trainingSession.findMany({
    include: {
      course: { select: { id: true, code: true, title: true } },
      _count: { select: { attendances: true } },
    },
    orderBy: { plannedDate: "desc" },
    take: 300,
  });
}

export async function getSession(db: TenantDb, id: string) {
  const s = await db.trainingSession.findUnique({
    where: { id },
    include: { course: true, attendances: true },
  });
  if (!s) return null;
  const [people, trainer, signatures, required] = await Promise.all([
    db.user.findMany({
      where: { id: { in: s.attendances.map((a) => a.userId) } },
      select: { id: true, fullName: true, jobTitle: true },
    }),
    s.trainerId
      ? db.user.findUnique({ where: { id: s.trainerId }, select: { fullName: true } })
      : null,
    db.electronicSignature.findMany({
      where: { entityType: SESSION, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
    db.trainingRequirement.findMany({ where: { courseId: s.courseId }, select: { userId: true } }),
  ]);
  const attendances = s.attendances
    .map((a) => ({ ...a, user: people.find((u) => u.id === a.userId) ?? null }))
    .sort((a, b) => (a.user?.fullName ?? "").localeCompare(b.user?.fullName ?? ""));
  return { ...s, attendances, trainer, signatures, requiredUserIds: required.map((r) => r.userId) };
}

export type SessionInput = {
  courseId: string;
  plannedDate: string;
  trainerId?: string | null;
  externalTrainer?: string | null;
  durationHours: number;
  location?: string | null;
};

/** Programa una sesión (plan de capacitación). Instructor interno o externo. */
export async function scheduleSession(ctx: ServiceContext, input: SessionInput) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const course = await ctx.db.trainingCourse.findUnique({ where: { id: input.courseId } });
  if (!course || !course.active) throw new ServiceError("not_found");
  if (input.trainerId) await requireActiveUser(ctx.db, input.trainerId);
  const externalTrainer = input.externalTrainer?.trim() || null;
  if (!input.trainerId && !externalTrainer) throw new ServiceError("trainer_required");
  if (!(input.durationHours > 0) || input.durationHours > 200) throw new ServiceError("validation");
  const data = {
    courseId: course.id,
    plannedDate: await parseDay(ctx, input.plannedDate),
    trainerId: input.trainerId || null,
    externalTrainer,
    durationHours: input.durationHours,
    location: input.location?.trim() || null,
  };
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "trainingSession", "CAP");
      const session = await tx.trainingSession.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          createdById: ctx.actor.id,
          ...data,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "training.schedule",
          entityType: SESSION,
          entityId: session.id,
          after: { code, ...data },
        },
        tx,
      );
      return session;
    }),
  );
}

export type AttendanceInput = { userId: string; attended: boolean; score: number | null };

/**
 * Registro de la sesión realizada, firmado (Elaboró) por el instructor interno o por quien gestiona la
 * capacitación: asistencia y nota de cada participante; "aprobó" se calcula con la nota mínima del curso.
 */
export async function completeSession(
  ctx: ServiceContext,
  id: string,
  input: {
    heldAt: string;
    attendances: AttendanceInput[];
    notes?: string | null;
    password: string;
  },
) {
  const s = await ctx.db.trainingSession.findUnique({ where: { id }, include: { course: true } });
  if (!s) throw new ServiceError("not_found");
  if (s.status !== "PLANNED") throw new ServiceError("invalid_state");
  if (s.trainerId !== ctx.actor.id && !(await hasPermission(ctx, "TRAINING_MANAGE")))
    throw new ServiceError("forbidden");
  const heldAt = await parseDay(ctx, input.heldAt, { notFuture: true });
  const ids = input.attendances.map((a) => a.userId);
  if (ids.length === 0) throw new ServiceError("users_required");
  if (new Set(ids).size !== ids.length) throw new ServiceError("validation");
  for (const u of ids) await requireActiveUser(ctx.db, u);
  const rows = input.attendances.map((a) => {
    const score = a.attended && a.score !== null && Number.isFinite(a.score) ? a.score : null;
    if (score !== null && (score < 0 || score > 100)) throw new ServiceError("validation");
    if (a.attended && s.course.passScore !== null && score === null)
      throw new ServiceError("score_required");
    return {
      userId: a.userId,
      attended: a.attended,
      score,
      passed: attendancePassed(a.attended, score, s.course.passScore),
    };
  });
  const notes = input.notes?.trim() || null;
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: SESSION,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.trainingAttendance.create({
        data: { organizationId: ctx.actor.organizationId, sessionId: id, ...r },
      });
    }
    const updated = await tx.trainingSession.update({
      where: { id },
      data: { status: "COMPLETED", heldAt, notes, completedById: ctx.actor.id },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: SESSION,
      entityId: id,
      contentHash: sha256(JSON.stringify({ code: s.code, heldAt, rows })),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "training.complete",
        entityType: SESSION,
        entityId: id,
        before: { status: s.status },
        after: {
          status: "COMPLETED",
          heldAt,
          attendees: rows.length,
          passed: rows.filter((r) => r.passed).length,
        },
      },
      tx,
    );
    return updated;
  });
}

export async function cancelSession(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, "TRAINING_MANAGE");
  const s = await ctx.db.trainingSession.findUnique({ where: { id } });
  if (!s) throw new ServiceError("not_found");
  if (s.status !== "PLANNED") throw new ServiceError("invalid_state");
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.trainingSession.update({
      where: { id },
      data: { status: "CANCELLED", notes: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "training.cancel",
        entityType: SESSION,
        entityId: id,
        before: { status: s.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}
