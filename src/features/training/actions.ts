"use server";

import { redirect } from "next/navigation";
import type { TrainingType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import {
  assignCourse,
  cancelSession,
  completeSession,
  createCourse,
  scheduleSession,
  unassignCourse,
  updateCourse,
  type AttendanceInput,
  type CourseInput,
} from "./service";

const BASE = "/mas/capacitacion";
const password = (fd: FormData) => String(fd.get("password") ?? "");
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};

const readCourse = (fd: FormData): Omit<CourseInput, "code"> => ({
  title: field(fd, "title"),
  type: field(fd, "type") as TrainingType,
  description: optional(fd, "description"),
  documentId: optional(fd, "documentId"),
  validityMonths: num(fd, "validityMonths"),
  passScore: num(fd, "passScore"),
});

export async function createCourseAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createCourse(await getServiceContext(), { code: field(fd, "code"), ...readCourse(fd) }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/cursos/${result.data.id}`);
}

export async function updateCourseAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/cursos/${id}`, BASE], (ctx) =>
    updateCourse(
      ctx,
      id,
      { ...readCourse(fd), active: checked(fd, "active") },
      field(fd, "reason"),
    ),
  );
}

export async function assignCourseAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/cursos/${id}`, `${BASE}/matriz`, BASE], (ctx) =>
    assignCourse(ctx, id, {
      userIds: fd.getAll("userIds").map(String),
      dueDate: optional(fd, "dueDate"),
    }),
  );
}

export async function unassignCourseAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/cursos/${id}`, `${BASE}/matriz`], (ctx) =>
    unassignCourse(ctx, field(fd, "requirementId"), field(fd, "reason")),
  );
}

export async function scheduleSessionAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    scheduleSession(await getServiceContext(), {
      courseId: field(fd, "courseId"),
      plannedDate: field(fd, "plannedDate"),
      trainerId: optional(fd, "trainerId"),
      externalTrainer: optional(fd, "externalTrainer"),
      durationHours: num(fd, "durationHours") ?? Number.NaN,
      location: optional(fd, "location"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/sesiones/${result.data.id}`);
}

/** Participantes: candidate (ids) y status_<id> = "attended" | "absent" | "" (no participa), score_<id>. */
export async function completeSessionAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  const attendances: AttendanceInput[] = fd.getAll("candidate").flatMap((v) => {
    const userId = String(v);
    const status = field(fd, `status_${userId}`);
    if (status !== "attended" && status !== "absent") return [];
    return [{ userId, attended: status === "attended", score: num(fd, `score_${userId}`) }];
  });
  return act([`${BASE}/sesiones/${id}`, `${BASE}/matriz`, BASE], (ctx) =>
    completeSession(ctx, id, {
      heldAt: field(fd, "heldAt"),
      attendances,
      notes: optional(fd, "notes"),
      password: password(fd),
    }),
  );
}

export async function cancelSessionAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/sesiones/${id}`, BASE], (ctx) =>
    cancelSession(ctx, id, field(fd, "reason")),
  );
}
