import type { PartyType, SwotType } from "@prisma/client";
import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { diff, logAudit } from "@/server/audit";
import { requirePermission } from "@/server/permissions";
import type { TenantDb } from "@/server/db/tenant-client";
import { parseStandards } from "../audits/service";
import { requireText } from "../quality/shared";

const ISSUE = "ContextIssue";
const PARTY = "InterestedParty";

export async function getContext(db: TenantDb, includeInactive = false) {
  const where = includeInactive ? {} : { active: true };
  const [issues, parties] = await Promise.all([
    db.contextIssue.findMany({ where, orderBy: [{ type: "asc" }, { createdAt: "asc" }] }),
    db.interestedParty.findMany({ where, orderBy: [{ type: "asc" }, { name: "asc" }] }),
  ]);
  return {
    issues: issues.map((i) => ({ ...i, standards: parseStandards(i.standards) })),
    parties: parties.map((p) => ({ ...p, standards: parseStandards(p.standards) })),
  };
}

export type IssueInput = {
  type: SwotType;
  description: string;
  impact?: string | null;
  processId?: string | null;
  standards: string[];
};

async function normalizeIssue(ctx: ServiceContext, input: IssueInput) {
  if (input.processId && !(await ctx.db.process.findUnique({ where: { id: input.processId } })))
    throw new ServiceError("not_found");
  return {
    type: input.type,
    description: requireText(input.description, "required_fields", 5),
    impact: input.impact?.trim() || null,
    processId: input.processId || null,
    standards: parseStandards(input.standards),
  };
}

/** Cuestión del contexto (FODA). Solo quien gestiona el SGI. */
export async function createIssue(ctx: ServiceContext, input: IssueInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  const data = await normalizeIssue(ctx, input);
  return ctx.db.$transaction(async (tx) => {
    const issue = await tx.contextIssue.create({
      data: { organizationId: ctx.actor.organizationId, createdById: ctx.actor.id, ...data },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "context.issue_create",
        entityType: ISSUE,
        entityId: issue.id,
        after: data,
      },
      tx,
    );
    return issue;
  });
}

/** Edición o desactivación (las cuestiones no se borran: quedan como histórico). */
export async function updateIssue(
  ctx: ServiceContext,
  id: string,
  input: IssueInput & { active: boolean },
) {
  await requirePermission(ctx, "SGI_MANAGE");
  const current = await ctx.db.contextIssue.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const next = { ...(await normalizeIssue(ctx, input)), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.contextIssue.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "context.issue_update",
        entityType: ISSUE,
        entityId: id,
        before: changes.before,
        after: changes.after,
      },
      tx,
    );
    return updated;
  });
}

export type PartyInput = {
  name: string;
  type: PartyType;
  needs: string;
  expectations?: string | null;
  response?: string | null;
  monitoring?: string | null;
  standards: string[];
};

const normalizeParty = (input: PartyInput) => ({
  name: requireText(input.name),
  type: input.type,
  needs: requireText(input.needs, "required_fields", 5),
  expectations: input.expectations?.trim() || null,
  response: input.response?.trim() || null,
  monitoring: input.monitoring?.trim() || null,
  standards: parseStandards(input.standards),
});

export async function createParty(ctx: ServiceContext, input: PartyInput) {
  await requirePermission(ctx, "SGI_MANAGE");
  const data = normalizeParty(input);
  return ctx.db.$transaction(async (tx) => {
    const party = await tx.interestedParty.create({
      data: { organizationId: ctx.actor.organizationId, createdById: ctx.actor.id, ...data },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "context.party_create",
        entityType: PARTY,
        entityId: party.id,
        after: data,
      },
      tx,
    );
    return party;
  });
}

export async function updateParty(
  ctx: ServiceContext,
  id: string,
  input: PartyInput & { active: boolean },
) {
  await requirePermission(ctx, "SGI_MANAGE");
  const current = await ctx.db.interestedParty.findUnique({ where: { id } });
  if (!current) throw new ServiceError("not_found");
  const next = { ...normalizeParty(input), active: input.active };
  const changes = diff(current, next);
  if (!changes.changed) return current;
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.interestedParty.update({ where: { id }, data: next });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "context.party_update",
        entityType: PARTY,
        entityId: id,
        before: changes.before,
        after: changes.after,
      },
      tx,
    );
    return updated;
  });
}
