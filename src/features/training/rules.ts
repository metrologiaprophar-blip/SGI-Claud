import { addMonths } from "@/lib/dates";

export type TrainingCellStatus = "CURRENT" | "EXPIRING" | "EXPIRED" | "PENDING" | "OVERDUE";

/**
 * Estado de un requisito de capacitación para una persona:
 * - CURRENT: aprobó una sesión y sigue vigente (EXPIRING si vence en 30 días);
 * - EXPIRED: la última aprobación caducó (validez del curso);
 * - PENDING / OVERDUE: nunca aprobó; OVERDUE si pasó la fecha límite asignada.
 */
export function trainingStatus(
  course: { validityMonths: number | null },
  lastPassedAt: Date | null,
  dueDate: Date | null,
  now = new Date(),
): { status: TrainingCellStatus; validUntil: Date | null } {
  if (lastPassedAt) {
    const validUntil = course.validityMonths
      ? addMonths(lastPassedAt, course.validityMonths)
      : null;
    if (!validUntil) return { status: "CURRENT", validUntil };
    if (validUntil < now) return { status: "EXPIRED", validUntil };
    const soon = new Date(now.getTime() + 30 * 86_400_000);
    return { status: validUntil <= soon ? "EXPIRING" : "CURRENT", validUntil };
  }
  return { status: dueDate && dueDate < now ? "OVERDUE" : "PENDING", validUntil: null };
}

/** Aprobó si asistió y, si el curso tiene nota mínima, la alcanzó. */
export function attendancePassed(
  attended: boolean,
  score: number | null,
  passScore: number | null,
) {
  if (!attended) return false;
  if (passScore === null) return true;
  return score !== null && score >= passScore;
}
