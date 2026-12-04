import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission, requirePermission } from "@/server/permissions";
import { recordSignature, verifySigner } from "@/server/signatures";
import { sha256 } from "@/server/storage";
import type { TenantDb } from "@/server/db/tenant-client";
import { requireText } from "../quality/shared";

export const POLICY_ENTITY = "PolicyVersion";

/** Política vigente, borrador en curso e histórico de versiones. */
export async function getPolicies(db: TenantDb) {
  const versions = await db.policyVersion.findMany({ orderBy: { version: "desc" } });
  const userIds = [
    ...new Set(
      versions.flatMap((v) => [v.preparedById, v.approvedById]).filter((x): x is string => !!x),
    ),
  ];
  const [users, signatures] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
    db.electronicSignature.findMany({
      where: { entityType: POLICY_ENTITY, entityId: { in: versions.map((v) => v.id) } },
      orderBy: { signedAt: "asc" },
    }),
  ]);
  const name = (id: string | null) => users.find((u) => u.id === id)?.fullName ?? null;
  const rows = versions.map((v) => ({
    ...v,
    preparedBy: name(v.preparedById),
    approvedBy: name(v.approvedById),
    signatures: signatures.filter((s) => s.entityId === v.id),
  }));
  return {
    current: rows.find((v) => v.status === "APPROVED") ?? null,
    draft: rows.find((v) => v.status === "DRAFT") ?? null,
    history: rows.filter((v) => v.status === "SUPERSEDED"),
  };
}

export type PolicyInput = {
  title: string;
  content: string;
  objectives?: string | null;
  changeSummary?: string | null;
};

const normalize = (input: PolicyInput) => ({
  title: requireText(input.title),
  content: requireText(input.content, "required_fields", 30),
  objectives: input.objectives?.trim() || null,
  changeSummary: input.changeSummary?.trim() || null,
});

/** Nuevo borrador (uno a la vez). Versión = última + 1. */
export async function createPolicyDraft(ctx: ServiceContext, input: PolicyInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  if (await ctx.db.policyVersion.findFirst({ where: { status: "DRAFT" } }))
    throw new ServiceError("draft_exists");
  const data = normalize(input);
  const last = await ctx.db.policyVersion.findFirst({
    orderBy: { version: "desc" },
    select: { version: true },
  });
  if (last && !data.changeSummary) throw new ServiceError("change_summary_required");
  return ctx.db.$transaction(async (tx) => {
    const version = (last?.version ?? 0) + 1;
    const draft = await tx.policyVersion.create({
      data: {
        organizationId: ctx.actor.organizationId,
        version,
        preparedById: ctx.actor.id,
        ...data,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "policy.draft",
        entityType: POLICY_ENTITY,
        entityId: draft.id,
        after: { version, ...data },
      },
      tx,
    );
    return draft;
  });
}

export async function updatePolicyDraft(ctx: ServiceContext, id: string, input: PolicyInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  const draft = await ctx.db.policyVersion.findUnique({ where: { id } });
  if (!draft) throw new ServiceError("not_found");
  if (draft.status !== "DRAFT") throw new ServiceError("invalid_state");
  const data = normalize(input);
  if (draft.version > 1 && !data.changeSummary) throw new ServiceError("change_summary_required");
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.policyVersion.update({ where: { id }, data });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "policy.update",
        entityType: POLICY_ENTITY,
        entityId: id,
        before: { title: draft.title, content: draft.content, objectives: draft.objectives },
        after: data,
      },
      tx,
    );
    return updated;
  });
}

/**
 * Aprobación por la alta dirección (Aprobó), distinta de quien la elaboró. La versión aprobada anterior pasa a
 * sustituida: solo hay una política vigente.
 */
export async function approvePolicy(ctx: ServiceContext, id: string, password: string) {
  await requirePermission(ctx, "MANAGEMENT_APPROVE");
  const draft = await ctx.db.policyVersion.findUnique({ where: { id } });
  if (!draft) throw new ServiceError("not_found");
  if (draft.status !== "DRAFT") throw new ServiceError("invalid_state");
  if (draft.preparedById === ctx.actor.id) throw new ServiceError("segregation_of_duties");
  const signer = await verifySigner(ctx, password, {
    meaning: "APPROVED",
    entityType: POLICY_ENTITY,
    entityId: id,
  });
  return ctx.db.$transaction(async (tx) => {
    const previous = await tx.policyVersion.findFirst({ where: { status: "APPROVED" } });
    if (previous) {
      await tx.policyVersion.update({ where: { id: previous.id }, data: { status: "SUPERSEDED" } });
      await logAudit(
        {
          ...auditBase(ctx),
          action: "policy.supersede",
          entityType: POLICY_ENTITY,
          entityId: previous.id,
          before: { status: "APPROVED" },
          after: { status: "SUPERSEDED", by: draft.version },
        },
        tx,
      );
    }
    const approvedAt = new Date();
    const updated = await tx.policyVersion.update({
      where: { id },
      data: { status: "APPROVED", approvedById: ctx.actor.id, approvedAt },
    });
    await recordSignature(ctx, tx, signer, {
      meaning: "APPROVED",
      entityType: POLICY_ENTITY,
      entityId: id,
      contentHash: sha256(
        JSON.stringify({
          version: draft.version,
          title: draft.title,
          content: draft.content,
          objectives: draft.objectives,
        }),
      ),
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "policy.approve",
        entityType: POLICY_ENTITY,
        entityId: id,
        before: { status: "DRAFT" },
        after: { status: "APPROVED", version: draft.version, approvedAt },
      },
      tx,
    );
    return updated;
  });
}

export async function canManagePolicy(ctx: ServiceContext) {
  const [manage, approve] = await Promise.all([
    hasPermission(ctx, "SGI_MANAGE"),
    hasPermission(ctx, "MANAGEMENT_APPROVE"),
  ]);
  return { manage, approve };
}
