import { Prisma, type LotStatus } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { addDays } from "@/lib/dates";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { parseDay, requireText } from "../quality/shared";

export const PRODUCT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
const ENTITY = "Product";

export function listProducts(db: TenantDb, filter: { q?: string; active?: boolean } = {}) {
  const q = filter.q?.trim();
  return db.product.findMany({
    where: {
      active: filter.active,
      ...(q
        ? {
            OR: [
              { code: { contains: q } },
              { name: { contains: q } },
              { sanitaryRegistration: { contains: q } },
            ],
          }
        : {}),
    },
    include: { _count: { select: { lots: true } } },
    orderBy: { code: "asc" },
  });
}

export async function getProduct(db: TenantDb, id: string) {
  const product = await db.product.findUnique({
    where: { id },
    include: { lots: { orderBy: { expiryDate: "asc" } } },
  });
  return product;
}

/** Lotes con su producto, para listas y selectores (despachos, devoluciones, retiros). */
export function listLots(db: TenantDb, filter: { status?: LotStatus; productId?: string } = {}) {
  return db.lot.findMany({
    where: { status: filter.status, productId: filter.productId },
    include: { product: { select: { code: true, name: true, requiresColdChain: true } } },
    orderBy: [{ expiryDate: "asc" }],
    take: 500,
  });
}

export type ProductInput = {
  code: string;
  name: string;
  presentation?: string | null;
  storageCondition?: string | null;
  requiresColdChain: boolean;
  sanitaryRegistration?: string | null;
  registrationExpiry?: string | null;
};

async function normalizeProduct(ctx: ServiceContext, input: Omit<ProductInput, "code">) {
  return {
    name: requireText(input.name),
    presentation: input.presentation?.trim() || null,
    storageCondition: input.storageCondition?.trim() || null,
    requiresColdChain: input.requiresColdChain,
    sanitaryRegistration: input.sanitaryRegistration?.trim() || null,
    registrationExpiry: input.registrationExpiry
      ? await parseDay(ctx, input.registrationExpiry)
      : null,
  };
}

export async function createProduct(ctx: ServiceContext, input: ProductInput) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const code = input.code.trim().toUpperCase();
  if (!PRODUCT_CODE_PATTERN.test(code)) throw new ServiceError("invalid_product_code");
  const data = await normalizeProduct(ctx, input);
  try {
    return await ctx.db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: { organizationId: ctx.actor.organizationId, code, ...data },
      });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "product.create",
          entityType: ENTITY,
          entityId: product.id,
          after: { code, ...data },
        },
        tx,
      );
      return product;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("product_code_taken");
    throw e;
  }
}

export async function updateProduct(
  ctx: ServiceContext,
  id: string,
  input: Omit<ProductInput, "code"> & { active: boolean },
  reason: string,
) {
  await requirePermission(ctx, "WAREHOUSE_MANAGE");
  const current = await ctx.db.product.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const text = requireText(reason, "reason_required", 3);
  const next = { ...(await normalizeProduct(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.product.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "product.update",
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

/** Avisos de vencimiento: lotes liberados y registros sanitarios que vencen en los próximos `days` días. */
export async function expiryAlerts(db: TenantDb, days = 90) {
  const now = new Date();
  const until = addDays(now, days);
  const [lots, registrations] = await Promise.all([
    db.lot.findMany({
      where: { status: { in: ["RELEASED", "QUARANTINE"] }, expiryDate: { lte: until } },
      include: { product: { select: { code: true, name: true } } },
      orderBy: { expiryDate: "asc" },
      take: 50,
    }),
    db.product.findMany({
      where: { active: true, registrationExpiry: { lte: until } },
      orderBy: { registrationExpiry: "asc" },
      take: 50,
    }),
  ]);
  return { lots, registrations };
}
