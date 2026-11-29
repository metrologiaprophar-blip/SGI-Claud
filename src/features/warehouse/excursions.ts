import type { ExcursionDecision, ExcursionStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { reportDeviation } from "../deviations/service";
import { orgTimezone, requireText } from "../quality/shared";

export const EXCURSION_ENTITY = "Excursion";

export function listExcursions(
  db: TenantDb,
  filter: { status?: ExcursionStatus; areaId?: string } = {},
) {
  return db.excursion.findMany({
    where: { status: filter.status, areaId: filter.areaId },
    include: {
      area: {
        select: {
          code: true,
          name: true,
          tempMin: true,
          tempMax: true,
          humidityMin: true,
          humidityMax: true,
        },
      },
    },
    orderBy: { startAt: "desc" },
    take: 200,
  });
}

export async function getExcursion(db: TenantDb, id: string) {
  const exc = await db.excursion.findUnique({ where: { id }, include: { area: true } });
  if (!exc) return null;
  const [readings, signatures, assessedBy, deviation] = await Promise.all([
    db.environmentalReading.findMany({
      where: { excursionId: id },
      orderBy: { readAt: "asc" },
      take: 2000,
    }),
    db.electronicSignature.findMany({
      where: { entityType: EXCURSION_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
    exc.assessedById
      ? db.user.findUnique({ where: { id: exc.assessedById }, select: { fullName: true } })
      : null,
    exc.deviationId
      ? db.deviation.findUnique({
          where: { id: exc.deviationId },
          select: { id: true, code: true, status: true },
        })
      : null,
  ]);
  const minutes = exc.endAt
    ? Math.round((exc.endAt.getTime() - exc.startAt.getTime()) / 60_000)
    : null;
  return { ...exc, readings, signatures, assessedBy, deviation, minutes };
}

export type AssessInput = {
  productImpact: string;
  affectedLots?: string | null;
  decision: ExcursionDecision;
  password: string;
};

/**
 * Evaluación de impacto por Garantía de Calidad (firma APPROVED). Solo cuando la excursión terminó
 * (hay una lectura de vuelta en rango). Las decisiones QUARANTINE/REJECT ponen en cuarentena o rechazan
 * los lotes indicados, que deben existir en la empresa.
 */
export async function assessExcursion(ctx: ServiceContext, id: string, input: AssessInput) {
  await requirePermission(ctx, "QA_APPROVE");
  const exc = await ctx.db.excursion.findUnique({ where: { id }, include: { area: true } });
  if (!exc) throw new ServiceError("not_found");
  if (exc.status !== "OPEN") throw new ServiceError("invalid_state");
  if (!exc.endAt) throw new ServiceError("excursion_ongoing");
  const productImpact = requireText(input.productImpact, "required_fields", 10);
  const affectedLots = input.affectedLots?.trim() || null;
  const lotNumbers = (affectedLots ?? "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const blocking = input.decision === "QUARANTINE" || input.decision === "REJECT";
  if (blocking && lotNumbers.length === 0) throw new ServiceError("affected_lots_required");
  const lots = blocking
    ? await ctx.db.lot.findMany({ where: { lotNumber: { in: lotNumbers } } })
    : [];
  if (blocking && lots.length === 0) throw new ServiceError("not_found");

  const content = {
    code: exc.code,
    startAt: exc.startAt,
    endAt: exc.endAt,
    productImpact,
    affectedLots,
    decision: input.decision,
  };
  const signer = await verifySigner(ctx, input.password, {
    meaning: "APPROVED",
    entityType: EXCURSION_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.excursion.update({
      where: { id },
      data: {
        status: "CLOSED",
        productImpact,
        affectedLots,
        decision: input.decision,
        assessedById: ctx.actor.id,
        assessedAt: new Date(),
      },
    });
    const newStatus = input.decision === "REJECT" ? "REJECTED" : "QUARANTINE";
    for (const lot of lots) {
      if (lot.status === "RECALLED" || lot.status === "REJECTED" || lot.status === newStatus)
        continue;
      await tx.lot.update({ where: { id: lot.id }, data: { status: newStatus } });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "lot.status",
          entityType: "Lot",
          entityId: lot.id,
          before: { status: lot.status },
          after: { status: newStatus, excursion: exc.code },
          reason: productImpact,
        },
        tx,
      );
    }
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: EXCURSION_ENTITY,
      entityId: id,
      contentHash: sha256(JSON.stringify(content)),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "excursion.assess",
        entityType: EXCURSION_ENTITY,
        entityId: id,
        before: { status: exc.status },
        after: { status: "CLOSED", decision: input.decision, affectedLots },
      },
      tx,
    );
    return updated;
  });
}

/** Abre una desviación (almacenamiento/transporte) vinculada a la excursión. */
export async function openDeviationFromExcursion(
  ctx: ServiceContext,
  id: string,
  processId: string,
) {
  const exc = await ctx.db.excursion.findUnique({ where: { id }, include: { area: true } });
  if (!exc) throw new ServiceError("not_found");
  if (exc.deviationId) throw new ServiceError("deviation_already_linked");
  if (!(await hasPermission(ctx, "QA_APPROVE")) && !(await hasPermission(ctx, "WAREHOUSE_MANAGE")))
    throw new ServiceError("forbidden");
  const tz = await orgTimezone(ctx);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(exc.startAt);
  const range = (min: number | null, max: number | null, unit: string) =>
    min === null && max === null ? null : `${min ?? "—"}…${max ?? "—"} ${unit}`;
  const observed = [
    range(exc.minTemperature, exc.maxTemperature, "°C"),
    range(exc.minHumidity, exc.maxHumidity, "%HR"),
  ]
    .filter(Boolean)
    .join(" · ");
  const deviation = await reportDeviation(ctx, {
    title: `${exc.area.code} ${exc.area.name}: excursión ambiental (${exc.code})`,
    description: `Excursión ${exc.code} en ${exc.area.name} desde ${exc.startAt.toISOString()}${exc.endAt ? ` hasta ${exc.endAt.toISOString()}` : " (en curso)"}. Valores registrados: ${observed || "—"}. Límites: ${exc.area.tempMin ?? "—"}…${exc.area.tempMax ?? "—"} °C, ${exc.area.humidityMin ?? "—"}…${exc.area.humidityMax ?? "—"} %HR.`,
    category: "STORAGE_TRANSPORT",
    processId,
    location: exc.area.location ?? exc.area.name,
    detectedAt: day,
    batches: exc.affectedLots,
    immediateAction: exc.productImpact
      ? `Evaluación de impacto: ${exc.productImpact}`
      : "Verificación del área y del producto almacenado; evaluación de impacto pendiente por QA.",
  });
  await ctx.db.$transaction(async (tx) => {
    await tx.excursion.update({ where: { id }, data: { deviationId: deviation.id } });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "excursion.deviation_link",
        entityType: EXCURSION_ENTITY,
        entityId: id,
        after: { deviationId: deviation.id, deviation: deviation.code },
      },
      tx,
    );
  });
  return deviation;
}
