import { Prisma, type ReviewStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { startOfDayInZone, todayInZone } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { nextCode, orgTimezone, requireText, withCodeRetry } from "../quality/shared";
import { APQR_SECTIONS, pickTexts, type TextMap } from "../reviews/sections";
import { buildProductSnapshot, type ProductSnapshot } from "../reviews/snapshots";

export const APQR_ENTITY = "ProductReview";
/** Secciones obligatorias para enviar la revisión. */
const REQUIRED = [
  "batchesSummary",
  "qualityResults",
  "deviations",
  "complaintsReturnsRecalls",
  "conclusion",
] as const;

export async function listProductReviews(db: TenantDb) {
  const rows = await db.productReview.findMany({
    orderBy: [{ year: "desc" }, { code: "desc" }],
    take: 200,
  });
  const products = await db.product.findMany({
    where: { id: { in: rows.map((r) => r.productId) } },
    select: { id: true, code: true, name: true },
  });
  return rows.map((r) => ({ ...r, product: products.find((p) => p.id === r.productId) ?? null }));
}

export async function getProductReview(db: TenantDb, id: string) {
  const r = await db.productReview.findUnique({ where: { id } });
  if (!r) return null;
  const [product, users, signatures] = await Promise.all([
    db.product.findUnique({ where: { id: r.productId } }),
    db.user.findMany({
      where: { id: { in: [r.preparedById, r.approvedById].filter((x): x is string => !!x) } },
      select: { id: true, fullName: true },
    }),
    db.electronicSignature.findMany({
      where: { entityType: APQR_ENTITY, entityId: id },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
  return {
    ...r,
    product,
    snapshot: (r.snapshot ?? null) as ProductSnapshot | null,
    sections: pickTexts(r.sections, APQR_SECTIONS),
    preparedBy: name(r.preparedById),
    approvedBy: name(r.approvedById),
    signatures,
  };
}

async function canPrepare(ctx: ServiceContext) {
  if (!(await hasPermission(ctx, "QA_APPROVE")) && !(await hasPermission(ctx, "SGI_MANAGE")))
    throw new ServiceError("forbidden");
}

async function yearRange(ctx: ServiceContext, year: number) {
  const tz = await orgTimezone(ctx);
  return {
    from: startOfDayInZone(`${year}-01-01`, tz),
    to: startOfDayInZone(`${year + 1}-01-01`, tz),
  };
}

/** Una revisión por producto y año (año en curso o anteriores). */
export async function createProductReview(
  ctx: ServiceContext,
  input: { productId: string; year: number },
) {
  await canPrepare(ctx);
  const product = await ctx.db.product.findUnique({ where: { id: input.productId } });
  if (!product) throw new ServiceError("not_found");
  const currentYear = Number(todayInZone(await orgTimezone(ctx)).slice(0, 4));
  if (!Number.isInteger(input.year) || input.year < 2000 || input.year > currentYear)
    throw new ServiceError("invalid_date");
  const { from, to } = await yearRange(ctx, input.year);
  const snapshot = await buildProductSnapshot(ctx.db, product.id, from, to);
  try {
    return await withCodeRetry(() =>
      ctx.db.$transaction(async (tx) => {
        const code = await nextCode(tx, "productReview", "RAP");
        const review = await tx.productReview.create({
          data: {
            organizationId: ctx.actor.organizationId,
            code,
            productId: product.id,
            year: input.year,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
            sections: {},
            preparedById: ctx.actor.id,
          },
        });
        await logAudit(
          {
            ...auditBase(ctx),
            action: "apqr.create",
            entityType: APQR_ENTITY,
            entityId: review.id,
            after: { code, product: product.code, year: input.year },
          },
          tx,
        );
        return review;
      }),
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
      if (target.includes("productId") || target.includes("year"))
        throw new ServiceError("apqr_exists");
    }
    throw e;
  }
}

async function load(ctx: ServiceContext, id: string, states: ReviewStatus[]) {
  const r = await ctx.db.productReview.findUnique({ where: { id } });
  if (!r) throw new ServiceError("not_found");
  if (!states.includes(r.status)) throw new ServiceError("invalid_state");
  return r;
}

export async function refreshProductSnapshot(ctx: ServiceContext, id: string) {
  await canPrepare(ctx);
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const { from, to } = await yearRange(ctx, r.year);
  const snapshot = await buildProductSnapshot(ctx.db, r.productId, from, to);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReview.update({
      where: { id },
      data: { snapshot: snapshot as unknown as Prisma.InputJsonValue },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "apqr.snapshot",
        entityType: APQR_ENTITY,
        entityId: id,
        after: { generatedAt: snapshot.generatedAt },
      },
      tx,
    );
    return updated;
  });
}

export async function saveProductReview(ctx: ServiceContext, id: string, sections: TextMap) {
  await canPrepare(ctx);
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const next = pickTexts(sections, APQR_SECTIONS);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReview.update({ where: { id }, data: { sections: next } });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "apqr.save",
        entityType: APQR_ENTITY,
        entityId: id,
        before: { sections: r.sections },
        after: { sections: next },
      },
      tx,
    );
    return updated;
  });
}

const contentHash = (r: { code: string; sections: unknown; snapshot: unknown }) =>
  sha256(JSON.stringify({ code: r.code, sections: r.sections, snapshot: r.snapshot }));

export async function submitProductReview(ctx: ServiceContext, id: string, password: string) {
  await canPrepare(ctx);
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const sections = pickTexts(r.sections, APQR_SECTIONS);
  if (REQUIRED.some((k) => !sections[k])) throw new ServiceError("review_incomplete");
  const signer = await verifySigner(ctx, password, {
    meaning: "AUTHORED",
    entityType: APQR_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReview.update({
      where: { id },
      data: { status: "PENDING_APPROVAL", preparedById: ctx.actor.id, returnComment: null },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "AUTHORED",
      entityType: APQR_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "apqr.submit",
        entityType: APQR_ENTITY,
        entityId: id,
        before: { status: r.status },
        after: { status: "PENDING_APPROVAL" },
      },
      tx,
    );
    return updated;
  });
}

/** Aprobación de Garantía de Calidad (Aprobó) o devolución con comentario; no aprueba quien la preparó. */
export async function decideProductReview(
  ctx: ServiceContext,
  id: string,
  input: { decision: "approve" | "return"; comment?: string | null; password: string },
) {
  await requirePermission(ctx, "QA_APPROVE");
  const r = await load(ctx, id, ["PENDING_APPROVAL"]);
  if (r.preparedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const approve = input.decision === "approve";
  const comment = approve
    ? input.comment?.trim() || null
    : requireText(input.comment, "comment_required", 3);
  const meaning = approve ? "APPROVED" : "REJECTED";
  const signer = await verifySigner(ctx, input.password, {
    meaning,
    entityType: APQR_ENTITY,
    entityId: id,
  });
  const status: ReviewStatus = approve ? "APPROVED" : "IN_PREPARATION";
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReview.update({
      where: { id },
      data: approve
        ? { status, approvedById: ctx.actor.id, approvedAt: new Date() }
        : { status, returnComment: comment },
    });
    await recordSignature(ctx, tx, signer, {
      meaning,
      entityType: APQR_ENTITY,
      entityId: id,
      contentHash: contentHash(r),
      comment,
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: approve ? "apqr.approve" : "apqr.return",
        entityType: APQR_ENTITY,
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

export async function cancelProductReview(ctx: ServiceContext, id: string, reason: string) {
  await canPrepare(ctx);
  const r = await load(ctx, id, ["IN_PREPARATION"]);
  const text = requireText(reason, "reason_required", 3);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.productReview.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: text },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "apqr.cancel",
        entityType: APQR_ENTITY,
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
