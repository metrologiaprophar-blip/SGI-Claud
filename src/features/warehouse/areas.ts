import { Prisma, type ReadingSource, type StorageAreaType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { zonedDateTime } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import {
  nextCode,
  orgTimezone,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { isOutOfRange, parseDataloggerCsv } from "./rules";

export const AREA_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
const ENTITY = "StorageArea";

/** Calibración del sensor vigente en un instante dado (equipo en servicio y con calibración no vencida). */
export function sensorValidAt(
  sensor: { status: string; nextCalibrationDue: Date | null } | null,
  at: Date,
) {
  if (!sensor) return null;
  return (
    sensor.status === "IN_SERVICE" && !!sensor.nextCalibrationDue && sensor.nextCalibrationDue >= at
  );
}

// ───────────────────────────── Áreas ─────────────────────────────

export async function listAreas(db: TenantDb) {
  const areas = await db.storageArea.findMany({ orderBy: { code: "asc" } });
  const sensorIds = areas.map((a) => a.sensorEquipmentId).filter((x): x is string => !!x);
  const [lastReadings, openExcursions, sensors] = await Promise.all([
    Promise.all(
      areas.map((a) =>
        db.environmentalReading.findFirst({ where: { areaId: a.id }, orderBy: { readAt: "desc" } }),
      ),
    ),
    db.excursion.groupBy({ by: ["areaId"], where: { status: "OPEN" }, _count: { _all: true } }),
    db.equipment.findMany({
      where: { id: { in: sensorIds } },
      select: { id: true, code: true, name: true, status: true, nextCalibrationDue: true },
    }),
  ]);
  const now = new Date();
  return areas.map((a, i) => {
    const sensor = sensors.find((s) => s.id === a.sensorEquipmentId) ?? null;
    return {
      ...a,
      lastReading: lastReadings[i] ?? null,
      openExcursions: openExcursions.find((e) => e.areaId === a.id)?._count._all ?? 0,
      sensor,
      sensorValid: sensorValidAt(sensor, now),
    };
  });
}

export async function getArea(db: TenantDb, id: string, days = 7) {
  const area = await db.storageArea.findUnique({ where: { id } });
  if (!area) return null;
  const since = new Date(Date.now() - days * 86_400_000);
  const [readings, excursions, sensor, responsible] = await Promise.all([
    db.environmentalReading.findMany({
      where: { areaId: id, readAt: { gte: since } },
      orderBy: { readAt: "asc" },
      take: 5000,
    }),
    db.excursion.findMany({ where: { areaId: id }, orderBy: { startAt: "desc" }, take: 20 }),
    area.sensorEquipmentId
      ? db.equipment.findUnique({
          where: { id: area.sensorEquipmentId },
          select: { id: true, code: true, name: true, status: true, nextCalibrationDue: true },
        })
      : null,
    db.user.findUnique({ where: { id: area.responsibleId }, select: { fullName: true } }),
  ]);
  return {
    ...area,
    readings,
    excursions,
    sensor,
    sensorValid: sensorValidAt(sensor, new Date()),
    responsible,
  };
}

export type AreaInput = {
  code: string;
  name: string;
  type: StorageAreaType;
  location?: string | null;
  tempMin?: number | null;
  tempMax?: number | null;
  humidityMin?: number | null;
  humidityMax?: number | null;
  sensorEquipmentId?: string | null;
  responsibleId: string;
};

const num = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? null : v;

async function normalizeArea(ctx: ServiceContext, input: Omit<AreaInput, "code">) {
  await requireActiveUser(ctx.db, input.responsibleId);
  if (input.sensorEquipmentId) {
    const sensor = await ctx.db.equipment.findUnique({ where: { id: input.sensorEquipmentId } });
    if (!sensor || sensor.status === "RETIRED") throw new ServiceError("not_found");
  }
  const data = {
    name: requireText(input.name),
    type: input.type,
    location: input.location?.trim() || null,
    tempMin: num(input.tempMin),
    tempMax: num(input.tempMax),
    humidityMin: num(input.humidityMin),
    humidityMax: num(input.humidityMax),
    sensorEquipmentId: input.sensorEquipmentId || null,
    responsibleId: input.responsibleId,
  };
  if (data.tempMin !== null && data.tempMax !== null && data.tempMin >= data.tempMax)
    throw new ServiceError("limits_invalid");
  if (
    data.humidityMin !== null &&
    data.humidityMax !== null &&
    data.humidityMin >= data.humidityMax
  )
    throw new ServiceError("limits_invalid");
  return data;
}

export async function createArea(ctx: ServiceContext, input: AreaInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const code = input.code.trim().toUpperCase();
  if (!AREA_CODE_PATTERN.test(code)) throw new ServiceError("invalid_area_code");
  const data = await normalizeArea(ctx, input);
  try {
    return await ctx.db.$transaction(async (tx) => {
      const area = await tx.storageArea.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "area.create",
          entityType: ENTITY,
          entityId: area.id,
          after: { code, ...data },
        },
        tx,
      );
      return area;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("area_code_taken");
    throw e;
  }
}

/** Cambiar límites o sensor exige motivo: afecta a la evaluación de las lecturas siguientes. */
export async function updateArea(
  ctx: ServiceContext,
  id: string,
  input: Omit<AreaInput, "code"> & { active?: boolean },
  reason: string,
) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const current = await ctx.db.storageArea.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeArea(ctx, input)), active: input.active ?? current.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.storageArea.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "area.update",
        entityType: ENTITY,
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

// ───────────────────────────── Lecturas y excursiones ─────────────────────────────

export type ReadingInput = { readAt: Date; temperature: number | null; humidity: number | null };

const MAX_READINGS = 20_000;

/**
 * Registra lecturas de un área en orden cronológico:
 * - marca fuera de rango según los límites del área y si el sensor tenía calibración vigente;
 * - ignora duplicados (misma área y misma hora: reimportación de un datalogger);
 * - fuera de rango → abre una excursión o amplía la que esté en curso;
 * - de vuelta en rango → cierra el periodo de la excursión (sigue abierta hasta la evaluación de QA).
 */
export async function recordReadings(
  ctx: ServiceContext,
  areaId: string,
  readings: ReadingInput[],
  source: ReadingSource,
) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const area = await ctx.db.storageArea.findUnique({ where: { id: areaId } });
  if (!area || !area.active) throw new ServiceError("not_found");
  if (readings.length === 0) throw new ServiceError("readings_required");
  if (readings.length > MAX_READINGS) throw new ServiceError("csv_too_large");
  const limit = new Date(Date.now() + 5 * 60_000);
  for (const r of readings) {
    if (Number.isNaN(r.readAt.getTime())) throw new ServiceError("invalid_date");
    if (r.readAt > limit) throw new ServiceError("date_in_future");
    if (r.temperature === null && r.humidity === null) throw new ServiceError("readings_required");
  }
  const sorted = [...readings].sort((a, b) => a.readAt.getTime() - b.readAt.getTime());
  const sensor = area.sensorEquipmentId
    ? await ctx.db.equipment.findUnique({ where: { id: area.sensorEquipmentId } })
    : null;
  const first = sorted[0]!.readAt;
  const last = sorted[sorted.length - 1]!.readAt;
  const seen = new Set(
    (
      await ctx.db.environmentalReading.findMany({
        where: { areaId, readAt: { gte: first, lte: last } },
        select: { readAt: true },
      })
    ).map((r) => r.readAt.getTime()),
  );

  return withCodeRetry(() =>
    ctx.db.$transaction(
      async (tx) => {
        let created = 0;
        let skipped = 0;
        let outOfRange = 0;
        const opened: string[] = [];
        const inserted = new Set(seen);
        let ongoing = await tx.excursion.findFirst({
          where: { areaId, endAt: null },
          orderBy: { startAt: "desc" },
        });

        for (const r of sorted) {
          if (inserted.has(r.readAt.getTime())) {
            skipped++;
            continue;
          }
          inserted.add(r.readAt.getTime());
          const out = isOutOfRange(area, r.temperature, r.humidity);
          let excursionId: string | null = null;
          if (out) {
            outOfRange++;
            if (!ongoing) {
              const code = await nextCode(tx, "excursion", "EXC");
              ongoing = await tx.excursion.create({
                data: { organizationId: ctx.actor.organizationId, code, areaId, startAt: r.readAt },
              });
              opened.push(code);
              await logAudit(
                {
                  ...auditBase(ctx),
                  action: "excursion.open",
                  entityType: "Excursion",
                  entityId: ongoing.id,
                  after: { code, area: area.code, startAt: r.readAt },
                },
                tx,
              );
            }
            const pick = (
              cur: number | null,
              v: number | null,
              fn: (a: number, b: number) => number,
            ) => (v === null ? cur : cur === null ? v : fn(cur, v));
            ongoing = await tx.excursion.update({
              where: { id: ongoing.id },
              data: {
                readingsCount: { increment: 1 },
                minTemperature: pick(ongoing.minTemperature, r.temperature, Math.min),
                maxTemperature: pick(ongoing.maxTemperature, r.temperature, Math.max),
                minHumidity: pick(ongoing.minHumidity, r.humidity, Math.min),
                maxHumidity: pick(ongoing.maxHumidity, r.humidity, Math.max),
              },
            });
            excursionId = ongoing.id;
          } else if (ongoing && r.readAt > ongoing.startAt) {
            await tx.excursion.update({ where: { id: ongoing.id }, data: { endAt: r.readAt } });
            await logAudit(
              {
                ...auditBase(ctx),
                action: "excursion.end",
                entityType: "Excursion",
                entityId: ongoing.id,
                after: { code: ongoing.code, endAt: r.readAt },
              },
              tx,
            );
            ongoing = null;
          }
          await tx.environmentalReading.create({
            data: {
              organizationId: ctx.actor.organizationId,
              areaId,
              readAt: r.readAt,
              temperature: r.temperature,
              humidity: r.humidity,
              source,
              outOfRange: out,
              sensorCalibrationValid: sensorValidAt(sensor, r.readAt),
              excursionId,
              recordedById: ctx.actor.id,
            },
          });
          created++;
        }
        await logAudit(
          {
            ...auditBase(ctx),
            action: "reading.record",
            entityType: ENTITY,
            entityId: areaId,
            after: { source, created, skipped, outOfRange, excursionsOpened: opened },
          },
          tx,
        );
        return { created, skipped, outOfRange, excursionsOpened: opened };
      },
      { timeout: 60_000 },
    ),
  );
}

/** Lectura manual: "AAAA-MM-DDTHH:mm" en la hora local de la empresa. */
export async function recordManualReading(
  ctx: ServiceContext,
  input: { areaId: string; readAt: string; temperature: number | null; humidity: number | null },
) {
  const tz = await orgTimezone(ctx);
  let readAt: Date;
  try {
    readAt = zonedDateTime(input.readAt, tz);
  } catch {
    throw new ServiceError("invalid_date");
  }
  return recordReadings(
    ctx,
    input.areaId,
    [{ readAt, temperature: num(input.temperature), humidity: num(input.humidity) }],
    "MANUAL",
  );
}

/** Importación del CSV de un datalogger. Un archivo con filas inválidas se rechaza completo. */
export async function importDataloggerCsv(ctx: ServiceContext, areaId: string, csv: string) {
  const parsed = parseDataloggerCsv(csv);
  if (parsed.errors.length > 0 || parsed.rows.length === 0)
    throw new ServiceError("csv_invalid", `Líneas: ${parsed.errors.slice(0, 10).join(", ")}`);
  const tz = await orgTimezone(ctx);
  return recordReadings(
    ctx,
    areaId,
    parsed.rows.map((r) => ({
      readAt: zonedDateTime(r.local, tz),
      temperature: r.temperature,
      humidity: r.humidity,
    })),
    "DATALOGGER",
  );
}
