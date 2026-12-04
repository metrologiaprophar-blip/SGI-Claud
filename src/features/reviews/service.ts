import type { Prisma, ReviewStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, parseDay, requireText, withCodeRetry } from "../quality/shared";
import { pickTexts, REVIEW_INPUTS, REVIEW_OUTPUTS, type TextMap } from "./sections";
import { buildReviewSnapshot, type ReviewSnapshot } from "./snapshots";

export const REVIEW_ENTITY = "ManagementReview";

export function listReviews(db: TenantDb) {
  return db.managementReview.findMany({ orderBy: { meetingDate: "desc" }, take: 100 });
}

export async function getReview(db: TenantDb, id: string) {
  const r = await db.managementReview.findUnique({
    where: { id },
    include: {
      actions: {
        include: { responsible: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!r) return null;
  const [users, signatures] = await Promise.all([
    db.user.findMany({
      where: { id: { in: [r.preparedById, r.approvedById].filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: REVIEW_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...r,
    snapshot: (r.snapshot ?? null) as ReviewSnapshot | null,
    inputs: pickTexts(r.inputs, REVIEW_INPUTS),
    outputs: pickTexts(r.outputs, REVIEW_OUTPUTS),
    preparedBy: name(r.preparedById),
    approvedBy: name(r.approvedById),
    signatures,
  };
}

export type ReviewInput = {
  title: string;
  periodFrom: string;
  periodTo: string;
  meetingDate: string;
  participants: string;
};

/** Nueva revisión: periodo cubierto, reunión y participantes; se toma la fotografía de datos del sistema. */
export async function createReview(ctx: ServiceContext, input: ReviewInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  const periodFrom = await parseDay(ctx, input.periodFrom);
  const periodToStart = await parseDay(ctx, input.periodTo);
  if (periodToStart < periodFrom) throw new ServiceError("invalid_date");
  const periodTo = new Date(periodToStart.getTime() + 86_400_000 - 1);
  const meetingDate = await parseDay(ctx, input.meetingDate);
  const data = {
    title: requireText(input.title),
    periodFrom,
    periodTo,
    meetingDate,
    participants: requireText(input.participants, "required_fields", 3),
  };
  const snapshot = await buildReviewSnapshot(ctx.db, periodFrom, new Date(periodTo.getTime() + 1));
  return withCodeRetry(() =>
    ctx.db.$transaction(async (tx) => {
      const code = await nextCode(tx, "managementReview", "RD");
      const review = await tx.managementReview.create({
        data: {
          organizationId: ctx.actor.organizationId,
          code,
          ...data,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          inputs: {},
          outputs: {},
          preparedById: ctx.actor.id,
        },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "review.create",
          entityType: REVIEW_ENTITY,
          entityId: review.id,
          after: { code, ...data },
        },
        tx,
      );
      return review;
    }),
  );
}

async function load(ctx: ServiceContext, id: string, states: ReviewStatus[]) {
  const r = await ctx.db.managementReview.findUnique({ where: { id } });
  if (!r) throw new ServiceError("not_found");
  if (!states.includes(r.status)) throw new ServiceError("invalid_state");
  return r;
}

/** Actualiza la fotografía de datos (solo en preparación). */
export async function refreshReviewSnapshot(ctx: ServiceContext, id: string) {
  await requirePermission(ctx, "SGI_MANAGE");
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const snapshot = await buildReviewSnapshot(
    ctx.db,
    r.periodFrom,
    new Date(r.periodTo.getTime() + 1),
  );
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.managementReview.update({
      where: { id },
      data: { snapshot: snapshot as unknown as Prisma.InputJsonValue },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "review.snapshot",
        entityType: REVIEW_ENTITY,
        entityId: id,
        after: { generatedAt: snapshot.generatedAt },
      },
      tx,
    );
    return updated;
  });
}

/** Guarda entradas y salidas (borrador). */
export async function saveReview(
  ctx: ServiceContext,
  id: string,
  input: { inputs: TextMap; outputs: TextMap },
) {
  await requirePermission(ctx, "SGI_MANAGE");
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const inputs = pickTexts(input.inputs, REVIEW_INPUTS);
  const outputs = pickTexts(input.outputs, REVIEW_OUTPUTS);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.managementReview.update({ where: { id }, data: { inputs, outputs } });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "review.save",
        entityType: REVIEW_ENTITY,
        entityId: id,
        before: { inputs: r.inputs, outputs: r.outputs },
        after: { inputs, outputs },
      },
      tx,
    );
    return updated;
  });
}

const contentHash = (r: { code: string; inputs: unknown; outputs: unknown; snapshot: unknown }) =>
  sha256(
    JSON.stringify({ code: r.code, inputs: r.inputs, outputs: r.outputs, snapshot: r.snapshot }),
  );

/** Envío a aprobación firmado (Elaboró): todas las salidas obligatorias y al menos la mitad de las entradas. */
export async function submitReview(ctx: ServiceContext, id: string, password: string) {
  await requirePermission(ctx, "SGI_MANAGE");
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const inputs = pickTexts(r.inputs, REVIEW_INPUTS);
  const outputs = pickTexts(r.outputs, REVIEW_OUTPUTS);
  if (
    REVIEW_OUTPUTS.some((k) => !outputs[k]) ||
    Object.keys(inputs).length < Math.ceil(REVIEW_INPUTS.length / 2)
  )
    throw new ServiceError("review_incomplete");
  const signer = await verifySigner(ctx, password, {
    meaning: "AUTHORED",
    entityType: REVIEW_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.managementReview.update({
      where: { id },
      data: { status: "PENDING_APPROVAL", preparedById: ctx.actor.id, returnComment: null },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: REVIEW_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "review.submit",
        entityType: REVIEW_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "PENDING_APPROVAL" },
      },
      tx,
    );
    return updated;
  });
}

/** La alta dirección aprueba (Aprobó) o devuelve con comentario; no aprueba quien la preparó. */
export async function decideReview(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "MANAGEMENT_APPROVE");
  const r = await load(ctx, id, ["PENDING_APPROVAL"]);
  if (r.preparedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: REVIEW_ENTITY,
    entityId: id,
  });
  const status: ReviewStatus = approve ? "APPROVED" : "IN_PREPARATION";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.managementReview.update({
      where: { id },
      data: approve
        ? { status, approvedById: ctx.actor.id, approvedAt: new Date() }
        : { status, returnComment: comment },
    });
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: REVIEW_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "review.approve" : "review.return",
        entityType: REVIEW_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status },
        reason: comment ?? undefined,
      },
      tx,
    );
    return updated;
  });
}

export async function cancelReview(ctx: ServiceContext, id: string, reason: string) {
  await requirePermission(ctx, "SGI_MANAGE");
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.managementReview.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "review.cancel",
        entityType: REVIEW_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}
