import { Prisma, type CleanroomGrade, type EmTestType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { zonedDateTime } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { reportDeviation } from "../deviations/service";
import { orgTimezone, requireText } from "../quality/shared";
import { defaultActionLimit, emStatus, TEST_UNITS } from "./rules";

const POINT = "MonitoringPoint";
export const POINT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;

export async function listPoints(db: TenantDb, includeInactive = false) {
  const points = await db.monitoringPoint.findMany({
    where: includeInactive ? {} : { active: true },
    include: { results: { orderBy: { sampledAt: "desc" }, take: 1 } },
    orderBy: [{ room: "asc" }, { code: "asc" }],
  });
  return points.map(({ results, ...p }) => ({ ...p, last: results[0] ?? null }));
}

export async function getPoint(db: TenantDb, id: string) {
  const p = await db.monitoringPoint.findUnique({
    where: { id },
    include: { results: { orderBy: { sampledAt: "desc" }, take: 200 } },
  });
  if (!p) return null;
  const devIds = p.results.map((r) => r.deviationId).filter((x): x is string => !!x);
  const deviations = devIds.length
    ? await db.deviation.findMany({
        where: { id: { in: devIds } },
        select: { id: true, code: true },
      })
    : [];
  return {
    ...p,
    results: p.results.map((r) => ({
      ...r,
      deviation: deviations.find((d) => d.id === r.deviationId) ?? null,
    })),
  };
}

/** Resultados en alerta o acción de los últimos `days` días. */
export function recentExcursions(db: TenantDb, days = 30) {
  return db.monitoringResult.findMany({
    where: { status: { not: "OK" }, sampledAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    include: { point: { select: { id: true, code: true, name: true, room: true, grade: true } } },
    orderBy: { sampledAt: "desc" },
    take: 50,
  });
}

export type PointInput = {
  code: string;
  name: string;
  room: string;
  grade: CleanroomGrade;
  testType: EmTestType;
  alertLimit?: number | null;
  actionLimit?: number | null;
  processId: string;
};

async function normalize(ctx: ServiceContext, input: Omit<PointInput, "code">) {
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  const actionLimit = input.actionLimit ?? defaultActionLimit(input.testType, input.grade);
  if (actionLimit === null || !Number.isFinite(actionLimit) || actionLimit < 0)
    throw new ServiceError("action_limit_required");
  const alertLimit = input.alertLimit ?? null;
  if (
    alertLimit !== null &&
    (!Number.isFinite(alertLimit) || alertLimit < 0 || alertLimit > actionLimit)
  )
    throw new ServiceError("limits_invalid");
  return {
    name: requireText(input.name),
    room: requireText(input.room, "required_fields", 1),
    grade: input.grade,
    testType: input.testType,
    alertLimit,
    actionLimit,
    unit: TEST_UNITS[input.testType],
    processId: input.processId,
  };
}

/** Alta de punto de monitoreo; sin límite de acción se usa el del Anexo 1 para el grado y ensayo. */
export async function createPoint(ctx: ServiceContext, input: PointInput) {
  await requirePermission(ctx, "PRODUCTION_MANAGE");
  const code = input.code.trim().toUpperCase();
  if (!POINT_CODE_PATTERN.test(code)) throw new ServiceError("invalid_point_code");
  const data = await normalize(ctx, input);
  try {
    return await ctx.db.$transaction(async (tx) => {
      const p = await tx.monitoringPoint.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "em.point_create",
          entityType: POINT,
          entityId: p.id,
          after: { code, ...data },
        },
        tx,
      );
      return p;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("point_code_taken");
    throw e;
  }
}

/** Cambiar límites exige motivo (afecta a la evaluación de los resultados siguientes). */
export async function updatePoint(
  ctx: ServiceContext,
  id: string,
  input: Omit<PointInput, "code"> & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, "PRODUCTION_MANAGE");
  const current = await ctx.db.monitoringPoint.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalize(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.monitoringPoint.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "em.point_update",
        entityType: POINT,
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

/**
 * Registra un resultado (producción o control de calidad). Alerta o acción exigen comentario; un resultado
 * de acción abre automáticamente una desviación (ambiente) vinculada al resultado.
 */
export async function recordResult(
  ctx: ServiceContext,
  pointId: string,
  input: { sampledAt: string; value: number; comment?: string | null },
) {
  if (!(await hasPermission(ctx, "PRODUCTION_MANAGE")) && !(await hasPermission(ctx, "QC_MANAGE")))
    throw new ServiceError("forbidden");
  const point = await ctx.db.monitoringPoint.findUnique({ where: { id: pointId } });
  if (!point || !point.active) throw new ServiceError("not_found");
  if (!Number.isFinite(input.value) || input.value < 0) throw new ServiceError("validation");
  const tz = await orgTimezone(ctx);
  let sampledAt: Date;
  try {
    sampledAt = zonedDateTime(input.sampledAt, tz);
  } catch {
    throw new ServiceError("invalid_date");
  }
  if (sampledAt.getTime() > Date.now() + 5 * 60_000) throw new ServiceError("date_in_future");
  const status = emStatus(input.value, point.alertLimit, point.actionLimit);
  const comment = input.comment?.trim() || null;
  if (status !== "OK" && !comment) throw new ServiceError("comment_required");
  const result = await ctx.db.$transaction(async (tx) => {
    const r = await tx.monitoringResult.create({
      data: {
        organizationId: ctx.actor.organizationId,
        pointId,
        sampledAt,
        value: input.value,
        status,
        comment,
        recordedById: ctx.actor.id,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "em.result",
        entityType: POINT,
        entityId: pointId,
        after: { resultId: r.id, sampledAt, value: input.value, status, comment },
      },
      tx,
    );
    return r;
  });
  if (status !== "ACTION") return result;
  const deviation = await reportDeviation(ctx, {
    title: `${point.code} (${point.room}, grado ${point.grade}): límite de acción superado`,
    description: `Resultado ${input.value} ${point.unit} > límite de acción ${point.actionLimit} ${point.unit} en ${point.name}. ${comment}`,
    category: "ENVIRONMENT",
    processId: point.processId,
    location: point.room,
    detectedAt: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(sampledAt),
    immediateAction:
      "Evaluación del impacto sobre los lotes fabricados en el área y limpieza/sanitización de refuerzo.",
  });
  return ctx.db.$transaction(async (tx) => {
    const r = await tx.monitoringResult.update({
      where: { id: result.id },
      data: { deviationId: deviation.id },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "em.deviation_link",
        entityType: POINT,
        entityId: pointId,
        after: { resultId: result.id, deviation: deviation.code },
      },
      tx,
    );
    return r;
  });
}
