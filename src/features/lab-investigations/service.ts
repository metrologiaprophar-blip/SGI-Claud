import type { LabConclusion, LabInvestigationStatus, LabResultType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { reportDeviation } from "../deviations/service";
import {
  nextCode,
  orgTimezone,
  parseDay,
  requireActiveUser,
  requireText,
  withCodeRetry,
} from "../quality/shared";
import { outOfSpec } from "./rules";

export const LAB_ENTITY = "LabInvestigation";

export async function listLabInvestigations(
  db: TenantDb,
  filter: { status?: LabInvestigationStatus; type?: LabResultType } = {},
) {
  const rows = await db.labInvestigation.findMany({
    where: { status: filter.status, type: filter.type },
    orderBy: { detectedAt: "desc" },
    take: 300,
  });
  const lots = await db.lot.findMany({
    where: { id: { in: rows.map((r) => r.lotId).filter((x): x is string => !!x) } },
    select: { id: true, lotNumber: true },
  });
  return rows.map((r) => ({ ...r, lot: lots.find((l) => l.id === r.lotId) ?? null }));
}

export async function getLabInvestigation(db: TenantDb, id: string) {
  const r = await db.labInvestigation.findUnique({ where: { id } });
  if (!r) return null;
  const ids = [r.analystId, r.recordedById, r.submittedById, r.closedById].filter(
    (x): x is string => !!x,
  );
  const [users, lot, product, equipment, deviation, capas, signatures] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    r.lotId
      ? db.lot.findUnique({
          where: { id: r.lotId },
          select: { id: true, lotNumber: true, status: true },
        })
      : null,
    r.productId
      ? db.product.findUnique({
          where: { id: r.productId },
          select: { id: true, code: true, name: true },
        })
      : null,
    r.equipmentId
      ? db.equipment.findUnique({
          where: { id: r.equipmentId },
          select: { id: true, code: true, name: true },
        })
      : null,
    r.deviationId
      ? db.deviation.findUnique({
          where: { id: r.deviationId },
          select: { id: true, code: true, status: true },
        })
      : null,
    db.capa.findMany({
      where: { source: "OOS", sourceReference: r.code },
      select: { id: true, code: true, status: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: LAB_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...r,
    analyst: name(r.analystId),
    recordedBy: name(r.recordedById),
    submittedBy: name(r.submittedById),
    closedBy: name(r.closedById),
    lot,
    product,
    equipment,
    deviation,
    capas,
    signatures,
  };
}

export type LabInput = {
  type: LabResultType;
  productId?: string | null;
  lotId?: string | null;
  sampleRef?: string | null;
  test: string;
  method?: string | null;
  specification: string;
  lowerLimit?: number | null;
  upperLimit?: number | null;
  result: number;
  unit: string;
  analystId: string;
  equipmentId?: string | null;
  detectedAt: string;
};

const num = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? null : v;

/**
 * Registro del resultado. Un OOS exige que el resultado esté fuera de los límites indicados; si afecta a un
 * lote, el lote queda en cuarentena (bloqueado) mientras dure la investigación.
 */
export async function createLabInvestigation(ctx: ServiceContext, input: LabInput) {
  await requirePermission(ctx, "QC_MANAGE");
  await requireActiveUser(ctx.db, input.analystId);
  const lot = input.lotId ? await ctx.db.lot.findUnique({ where: { id: input.lotId } }) : null;
  if (input.lotId && !lot) throw new ServiceError("not_found");
  const productId = lot?.productId ?? input.productId ?? null;
  if (productId && !(await ctx.db.product.findUnique({ where: { id: productId } })))
    throw new ServiceError("not_found");
  if (
    input.equipmentId &&
    !(await ctx.db.equipment.findUnique({ where: { id: input.equipmentId } }))
  )
    throw new ServiceError("not_found");
  const lowerLimit = num(input.lowerLimit);
  const upperLimit = num(input.upperLimit);
  if (lowerLimit !== null && upperLimit !== null && lowerLimit >= upperLimit)
    throw new ServiceError("limits_invalid");
  if (!Number.isFinite(input.result)) throw new ServiceError("validation");
  if (input.type === "OOS") {
    if (lowerLimit === null && upperLimit === null) throw new ServiceError("limits_required");
    if (!outOfSpec(input.result, lowerLimit, upperLimit))
      throw new ServiceError("result_within_spec");
  }
  const data = {
    type: input.type,
    productId,
    lotId: lot?.id ?? null,
    sampleRef: input.sampleRef?.trim() || null,
    test: requireText(input.test, "required_fields", 2),
    method: input.method?.trim() || null,
    specification: requireText(input.specification, "required_fields", 1),
    lowerLimit,
    upperLimit,
    result: input.result,
    unit: requireText(input.unit, "required_fields", 1),
    analystId: input.analystId,
    equipmentId: input.equipmentId || null,
    detectedAt: await parseDay(ctx, input.detectedAt, { notFuture: true }),
  };
  const block = input.type === "OOS" && lot && lot.status === "RELEASED";
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "labInvestigation", input.type);
      const inv = await tx.labInvestigation.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          recordedById: ctx.actor.id,
          previousLotStatus: input.type === "OOS" && lot ? lot.status : null,
          ...data,
        },
      });
      if (block) {
        await tx.lot.update({ where: { id: lot.id }, data: { status: "QUARANTINE" } });
        await logAudit(
          {
            ...auditBase(ctx),
            action: "lot.status",
            entityType: "Lot",
            entityId: lot.id,
            before: { status: lot.status },
            after: { status: "QUARANTINE", oos: code },
          },
          tx,
        );
      }
      await logAudit(
        {
          ...auditBase(ctx),
          action: "oos.create",
          entityType: LAB_ENTITY,
          entityId: inv.id,
          after: { code, ...data },
        },
        tx,
      );
      return inv;
    }),
  );
}

async function load(ctx: ServiceContext, id: string, states: LabInvestigationStatus[]) {
  const r = await ctx.db.labInvestigation.findUnique({ where: { id } });
  if (!r) throw new ServiceError("not_found");
  if (!states.includes(r.status)) throw new ServiceError("invalid_state");
  return r;
}

async function canInvestigate(ctx: ServiceContext, r: { analystId: string }) {
  if (r.analystId !== ctx.actor.id && !(await hasPermission(ctx, "QC_MANAGE")))
    throw new ServiceError("forbidden");
}

/**
 * Fase I (investigación de laboratorio), firmada (Elaboró). Con error de laboratorio confirmado se propone
 * invalidar el resultado y pasa a QA; si no, pasa a la fase II y, en un OOS, abre una desviación (laboratorio).
 */
export async function completePhase1(
  ctx: ServiceContext,
  id: string,
  input: {
    findings: string;
    labError: boolean;
    retestResults?: string | null;
    processId?: string | null;
    password: string;
  },
) {
  const r = await load(ctx, id, ["PHASE_I"]);
  await canInvestigate(ctx, r);
  const findings = requireText(input.findings, "required_fields", 10);
  if (!input.labError && r.type === "OOS" && !input.processId)
    throw new ServiceError("process_required");
  if (input.processId && !(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  const retestResults = input.retestResults?.trim() || null;
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: LAB_ENTITY,
    entityId: id,
  });
  let deviationId: string | null = null;
  if (!input.labError && r.type === "OOS") {
    const lot = r.lotId ? await ctx.db.lot.findUnique({ where: { id: r.lotId } }) : null;
    const tz = await orgTimezone(ctx);
    const deviation = await reportDeviation(ctx, {
      title: `${r.code}: ${r.test} fuera de especificación`,
      description: `Resultado ${r.result} ${r.unit} frente a la especificación ${r.specification}. Fase I sin error de laboratorio asignable: ${findings}`,
      category: "LABORATORY",
      processId: input.processId!,
      detectedAt: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(r.detectedAt),
      batches: lot?.lotNumber ?? null,
      immediateAction: lot
        ? `Lote ${lot.lotNumber} en cuarentena hasta concluir la investigación ${r.code}.`
        : `Investigación ${r.code} en fase II.`,
    });
    deviationId = deviation.id;
  }
  const status: LabInvestigationStatus = input.labError ? "PENDING_QA" : "PHASE_II";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.labInvestigation.update({
      where: { id },
      data: {
        phase1Findings: findings,
        labError: input.labError,
        retestResults,
        status,
        ...(input.labError
          ? { conclusion: "INVALIDATED" as LabConclusion, submittedById: ctx.actor.id }
          : {}),
        ...(deviationId ? { deviationId } : {}),
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: LAB_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: r.code,
          phase: 1,
          findings,
          labError: input.labError,
          retestResults,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "oos.phase1",
        entityType: LAB_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status, labError: input.labError, deviationId },
      },
      tx,
    );
    return updated;
  });
}

/** Fase II (investigación completa: fabricación, materiales, método), firmada, con la conclusión propuesta. */
export async function completePhase2(
  ctx: ServiceContext,
  id: string,
  input: { findings: string; rootCause: string; conclusion: LabConclusion; password: string },
) {
  const r = await load(ctx, id, ["PHASE_II"]);
  await canInvestigate(ctx, r);
  const findings = requireText(input.findings, "required_fields", 10);
  const rootCause = requireText(input.rootCause, "required_fields", 5);
  const signer = await verifySigner(ctx, input.password, {
    meaning: "AUTHORED",
    entityType: LAB_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.labInvestigation.update({
      where: { id },
      data: {
        phase2Findings: findings,
        rootCause,
        conclusion: input.conclusion,
        status: "PENDING_QA",
        submittedById: ctx.actor.id,
      },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: LAB_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: r.code,
          phase: 2,
          findings,
          rootCause,
          conclusion: input.conclusion,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "oos.phase2",
        entityType: LAB_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "PENDING_QA", conclusion: input.conclusion },
      },
      tx,
    );
    return updated;
  });
}

/**
 * Cierre por Garantía de Calidad (distinto de quien envió la investigación). Efecto en el lote de un OOS:
 * confirmado → rechazado; invalidado → recupera su estado previo; no concluyente → sigue en cuarentena
 * (QA decide su destino en el expediente de lote). "Devolver" regresa a la fase anterior con comentario.
 */
export async function closeLabInvestigation(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const r = await load(ctx, id, ["PENDING_QA"]);
  if (r.submittedById === ctx.actor.id || r.analystId === ctx.actor.id)
    throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: LAB_ENTITY,
    entityId: id,
  });
  const status: LabInvestigationStatus = approve ? "CLOSED" : r.labError ? "PHASE_I" : "PHASE_II";
  const lot = r.lotId ? await ctx.db.lot.findUnique({ where: { id: r.lotId } }) : null;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.labInvestigation.update({
      where: { id },
      data: approve
        ? { status, closeComment: comment, closedById: ctx.actor.id, closedAt: new Date() }
        : { status, closeComment: comment },
    });
    if (approve && r.type === "OOS" && lot && lot.status !== "RECALLED") {
      const next =
        r.conclusion === "CONFIRMED"
          ? "REJECTED"
          : r.conclusion === "INVALIDATED" && lot.status === "QUARANTINE" && r.previousLotStatus
            ? r.previousLotStatus
            : null;
      if (next && next !== lot.status) {
        await tx.lot.update({ where: { id: lot.id }, data: { status: next } });
        await logAudit(
          {
            ...auditBase(ctx),
            action: "lot.status",
            entityType: "Lot",
            entityId: lot.id,
            before: { status: lot.status },
            after: { status: next, oos: r.code },
          },
          tx,
        );
      }
    }
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: LAB_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          code: r.code,
          conclusion: r.conclusion,
          phase1: r.phase1Findings,
          phase2: r.phase2Findings,
        }),
      ),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "oos.close" : "oos.return",
        entityType: LAB_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status, conclusion: r.conclusion },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}
