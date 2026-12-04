import {
  Prisma,
  type IndicatorDirection,
  type IndicatorFrequency,
  type IndicatorSource,
} from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { startOfDayInZone, todayInZone } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { parseStandards } from "../audits/service";
import { orgTimezone, requireActiveUser, requireText } from "../quality/shared";
import { trainingMatrix } from "../training/service";
import { isValidPeriod, measurementStatus, periodBounds, periodOf, validWarning } from "./rules";

export const INDICATOR_ENTITY = "Indicator";
export const INDICATOR_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;

export async function listIndicators(db: TenantDb, filter: { active?: boolean } = {}) {
  const indicators = await db.indicator.findMany({
    where: { active: filter.active },
    include: { measurements: { orderBy: { period: "desc" }, take: 1 } },
    orderBy: { code: "asc" },
  });
  return indicators.map(({ measurements, ...i }) => ({
    ...i,
    standards: parseStandards(i.standards),
    last: measurements[0] ?? null,
  }));
}

export async function getIndicator(db: TenantDb, id: string) {
  const ind = await db.indicator.findUnique({
    where: { id },
    include: { measurements: { orderBy: { period: "asc" } } },
  });
  if (!ind) return null;
  const ids = [...new Set([ind.ownerId, ...ind.measurements.map((m) => m.recordedById)])];
  const [users, process, capas] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    db.process.findUnique({ where: { id: ind.processId }, select: { code: true, name: true } }),
    db.capa.findMany({
      where: { source: "INDICATOR", sourceReference: { startsWith: `${ind.code}:` } },
      select: { id: true, code: true, status: true, sourceReference: true },
    }),
  ]);
  const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? null;
  return {
    ...ind,
    standards: parseStandards(ind.standards),
    owner: name(ind.ownerId),
    process,
    capas,
    measurements: ind.measurements.map((m) => ({ ...m, recordedBy: name(m.recordedById) })),
  };
}

export type IndicatorInput = {
  code: string;
  name: string;
  objective?: string | null;
  processId: string;
  standards: string[];
  unit: string;
  formula: string;
  frequency: IndicatorFrequency;
  direction: IndicatorDirection;
  target: number;
  warning?: number | null;
  source: IndicatorSource;
  ownerId: string;
};

async function normalize(ctx: ServiceContext, input: Omit<IndicatorInput, "code">) {
  if (!(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  await requireActiveUser(ctx.db, input.ownerId);
  const warning = input.warning ?? null;
  if (!Number.isFinite(input.target) || (warning !== null && !Number.isFinite(warning)))
    throw new ServiceError("validation");
  if (!validWarning(input.target, warning, input.direction))
    throw new ServiceError("warning_invalid");
  return {
    name: requireText(input.name),
    objective: input.objective?.trim() || null,
    processId: input.processId,
    standards: parseStandards(input.standards),
    unit: requireText(input.unit, "required_fields", 1),
    formula: requireText(input.formula, "required_fields", 3),
    frequency: input.frequency,
    direction: input.direction,
    target: input.target,
    warning,
    source: input.source,
    ownerId: input.ownerId,
  };
}

export async function createIndicator(ctx: ServiceContext, input: IndicatorInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  const code = input.code.trim().toUpperCase();
  if (!INDICATOR_CODE_PATTERN.test(code)) throw new ServiceError("invalid_indicator_code");
  const data = await normalize(ctx, input);
  try {
    return await ctx.db.$transaction(async (tx) => {
      const ind = await tx.indicator.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "indicator.create",
          entityType: INDICATOR_ENTITY,
          entityId: ind.id,
          after: { code, ...data },
        },
        tx,
      );
      return ind;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("indicator_code_taken");
    throw e;
  }
}

/** Cambiar meta, fórmula o frecuencia exige motivo (afecta a la comparación con mediciones previas). */
export async function updateIndicator(
  ctx: ServiceContext,
  id: string,
  input: Omit<IndicatorInput, "code"> & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, "SGI_MANAGE");
  const current = await ctx.db.indicator.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalize(ctx, input)), active: input.active };
  if (
    next.frequency !== current.frequency &&
    (await ctx.db.indicatorMeasurement.count({ where: { indicatorId: id } })) > 0
  )
    throw new ServiceError("frequency_locked");
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.indicator.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "indicator.update",
        entityType: INDICATOR_ENTITY,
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

/** Valor calculado con los datos del sistema para el periodo (indicadores automáticos). */
export async function computeIndicatorValue(
  ctx: ServiceContext,
  source: IndicatorSource,
  frequency: IndicatorFrequency,
  period: string,
) {
  if (source === "MANUAL") return null;
  const tz = await orgTimezone(ctx);
  const { from, to } = periodBounds(frequency, period);
  const start = startOfDayInZone(from, tz);
  const end = new Date(startOfDayInZone(to, tz).getTime() + 86_400_000);
  const now = new Date();
  const cut = end < now ? end : now;
  const db = ctx.db;
  const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 1000) / 10);
  switch (source) {
    case "TRAINING_COMPLIANCE":
      return (await trainingMatrix(db)).compliance;
    case "CALIBRATION_COMPLIANCE": {
      const eq = await db.equipment.findMany({
        where: { status: { not: "RETIRED" }, calibrationIntervalMonths: { not: null } },
        select: { nextCalibrationDue: true },
      });
      return pct(
        eq.filter((e) => e.nextCalibrationDue && e.nextCalibrationDue >= cut).length,
        eq.length,
      );
    }
    case "COMPLAINTS_RECEIVED":
      return db.complaint.count({
        where: { receivedAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      });
    case "TEMPERATURE_EXCURSIONS":
      return db.excursion.count({ where: { startAt: { gte: start, lt: end } } });
    case "AUDIT_PLAN_PROGRESS": {
      const audits = await db.audit.findMany({
        where: { plannedDate: { gte: start, lt: end }, status: { not: "CANCELLED" } },
        select: { status: true },
      });
      return pct(audits.filter((a) => a.status === "CLOSED").length, audits.length);
    }
    case "CAPA_ON_TIME": {
      const capas = await db.capa.findMany({
        where: { status: "CLOSED", closedAt: { gte: start, lt: end } },
        select: { closedAt: true, targetDate: true },
      });
      const onTime = capas.filter(
        (c) => c.closedAt && c.closedAt.getTime() < c.targetDate.getTime() + 86_400_000,
      );
      return pct(onTime.length, capas.length);
    }
  }
}

async function canMeasure(ctx: ServiceContext, ind: { ownerId: string }) {
  return ind.ownerId === ctx.actor.id || (await hasPermission(ctx, "SGI_MANAGE"));
}

/**
 * Registra la medición del periodo (no futuro). Si ya existe, es una corrección y exige motivo. El estado
 * (cumple / alerta / no cumple) se calcula con la meta vigente.
 */
export async function recordMeasurement(
  ctx: ServiceContext,
  id: string,
  input: { period: string; value: number; comment?: string | null; reason?: string | null },
) {
  const ind = await ctx.db.indicator.findUnique({ where: { id } });
  if (!ind || !ind.active) throw new ServiceError("not_found");
  if (!(await canMeasure(ctx, ind))) throw new ServiceError("forbidden");
  const period = input.period.trim().toUpperCase();
  if (!isValidPeriod(ind.frequency, period)) throw new ServiceError("invalid_period");
  const today = todayInZone(await orgTimezone(ctx));
  if (period > periodOf(ind.frequency, today)) throw new ServiceError("date_in_future");
  if (!Number.isFinite(input.value)) throw new ServiceError("validation");
  const status = measurementStatus(input.value, ind.target, ind.warning, ind.direction);
  const comment = input.comment?.trim() || null;
  if (status === "NOT_MET" && !comment) throw new ServiceError("comment_required");
  const existing = await ctx.db.indicatorMeasurement.findFirst({
    where: { indicatorId: id, period },
  });
  const reason = existing ? requireText(input.reason, "reason_required", 3) : null;
  return ctx.db.$transaction(async (tx) => {
    const data = { value: input.value, status, comment, recordedById: ctx.actor.id };
    const m = existing
      ? await tx.indicatorMeasurement.update({ where: { id: existing.id }, data })
      : await tx.indicatorMeasurement.create({
          data: { organizationId: ctx.actor.organizationId, indicatorId: id, period, ...data },
        });
    await logAudit(
      {
        ...auditBase(ctx),
        action: existing ? "indicator.correct" : "indicator.measure",
        entityType: INDICATOR_ENTITY,
        entityId: id,
        before: existing
          ? { period, value: existing.value, status: existing.status, comment: existing.comment }
          : undefined,
        after: { period, value: input.value, status, comment },
        reason: reason ?? undefined,
      },
      tx,
    );
    return m;
  });
}

/** Resumen para el panel: estado de la última medición de cada indicador activo. */
export async function indicatorSummary(db: TenantDb) {
  const list = await listIndicators(db, { active: true });
  return {
    total: list.length,
    met: list.filter((i) => i.last?.status === "MET").length,
    warning: list.filter((i) => i.last?.status === "WARNING").length,
    notMet: list.filter((i) => i.last?.status === "NOT_MET").length,
    noData: list.filter((i) => !i.last).length,
    list,
  };
}
