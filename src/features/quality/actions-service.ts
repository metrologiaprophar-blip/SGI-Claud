import { ServiceError } from "@/lib/errors";
import { auditBase, type ServiceContext } from "@/server/context";
import { logAudit } from "@/server/audit";
import { hasPermission } from "@/server/permissions";
import { parseDay, requireActiveUser, requireText } from "./shared";

export type ActionInput = { description: string; responsibleId: string; dueDate: string };
export type ActionParent =
  { capaId: string } | { changeControlId: string } | { riskId: string } | { reviewId: string };

/** Estados del registro padre en los que se pueden ejecutar acciones. */
const EXECUTABLE: Record<"capa" | "change" | "risk" | "review", string[]> = {
  capa: ["IN_PROGRESS"],
  change: ["APPROVED"],
  risk: ["OPEN", "MONITORING"],
  review: ["APPROVED"],
};

/** Padre de una acción guardada. */
export function parentOf(action: {
  capaId: string | null;
  changeControlId: string | null;
  riskId: string | null;
  reviewId: string | null;
}): ActionParent {
  if (action.capaId) return { capaId: action.capaId };
  if (action.changeControlId) return { changeControlId: action.changeControlId };
  if (action.riskId) return { riskId: action.riskId };
  return { reviewId: action.reviewId! };
}

async function loadParent(ctx: ServiceContext, parent: ActionParent) {
  if ("capaId" in parent) {
    const capa = await ctx.db.capa.findUnique({ where: { id: parent.capaId } });
    if (!capa) throw new ServiceError("not_found");
    return {
      kind: "capa" as const,
      status: capa.status as string,
      ownerId: capa.ownerId,
      entityType: "Capa",
      id: capa.id,
    };
  }
  if ("changeControlId" in parent) {
    const change = await ctx.db.changeControl.findUnique({ where: { id: parent.changeControlId } });
    if (!change) throw new ServiceError("not_found");
    return {
      kind: "change" as const,
      status: change.status as string,
      ownerId: change.requesterId,
      entityType: "ChangeControl",
      id: change.id,
    };
  }
  if ("riskId" in parent) {
    const risk = await ctx.db.risk.findUnique({ where: { id: parent.riskId } });
    if (!risk) throw new ServiceError("not_found");
    return {
      kind: "risk" as const,
      status: risk.status as string,
      ownerId: risk.ownerId,
      entityType: "Risk",
      id: risk.id,
    };
  }
  const review = await ctx.db.managementReview.findUnique({ where: { id: parent.reviewId } });
  if (!review) throw new ServiceError("not_found");
  return {
    kind: "review" as const,
    status: review.status as string,
    ownerId: review.preparedById,
    entityType: "ManagementReview",
    id: review.id,
  };
}

/** ¿Puede esta persona añadir acciones al padre en su estado actual? */
async function canAdd(ctx: ServiceContext, p: Awaited<ReturnType<typeof loadParent>>) {
  switch (p.kind) {
    case "capa":
      if (!["OPEN", "IN_PROGRESS"].includes(p.status)) throw new ServiceError("invalid_state");
      return p.ownerId === ctx.actor.id || (await hasPermission(ctx, "QA_APPROVE"));
    case "change":
      return p.status === "IN_ASSESSMENT" && (await hasPermission(ctx, "QA_APPROVE"));
    case "risk":
      if (p.status === "CLOSED") throw new ServiceError("invalid_state");
      return p.ownerId === ctx.actor.id || (await hasPermission(ctx, "RISK_MANAGE"));
    case "review":
      if (!["IN_PREPARATION", "APPROVED"].includes(p.status))
        throw new ServiceError("invalid_state");
      return hasPermission(ctx, "SGI_MANAGE");
  }
}

/** Quién puede anular acciones: QA o quien gestiona el registro padre (riesgos, revisión). */
async function canCancel(ctx: ServiceContext, kind: "capa" | "change" | "risk" | "review") {
  if (await hasPermission(ctx, "QA_APPROVE")) return true;
  if (kind === "risk") return hasPermission(ctx, "RISK_MANAGE");
  if (kind === "review") return hasPermission(ctx, "SGI_MANAGE");
  return false;
}

/**
 * Añade una acción al plan. CAPA: el responsable de la CAPA o QA, mientras esté abierta o en curso.
 * Cambio: solo QA, durante la evaluación.
 */
export async function addAction(ctx: ServiceContext, parent: ActionParent, input: ActionInput) {
  const p = await loadParent(ctx, parent);
  if (!(await canAdd(ctx, p))) throw new ServiceError("forbidden");
  const description = requireText(input.description, "required_fields", 5);
  await requireActiveUser(ctx.db, input.responsibleId);
  const dueDate = await parseDay(ctx, input.dueDate, { notPast: true });
  return ctx.db.$transaction(async (tx) => {
    const action = await tx.qualityAction.create({
      data: {
        organizationId: ctx.actor.organizationId,
        ...parent,
        description,
        responsibleId: input.responsibleId,
        dueDate,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "quality.action.create",
        entityType: p.entityType,
        entityId: p.id,
        after: { actionId: action.id, description, responsibleId: input.responsibleId, dueDate },
      },
      tx,
    );
    return action;
  });
}

/** El responsable registra la ejecución de su acción con la evidencia. */
export async function completeAction(ctx: ServiceContext, actionId: string, evidence: string) {
  const action = await ctx.db.qualityAction.findUnique({ where: { id: actionId } });
  if (!action) throw new ServiceError("not_found");
  if (action.responsibleId !== ctx.actor.id) throw new ServiceError("forbidden");
  if (action.status !== "PENDING") throw new ServiceError("invalid_state");
  const p = await loadParent(ctx, parentOf(action));
  if (!EXECUTABLE[p.kind].includes(p.status)) throw new ServiceError("invalid_state");
  const text = requireText(evidence, "evidence_required", 5);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.qualityAction.update({
      where: { id: actionId },
      data: {
        status: "DONE",
        evidence: text,
        completedAt: new Date(),
        completedById: ctx.actor.id,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "quality.action.complete",
        entityType: p.entityType,
        entityId: p.id,
        before: { actionId, status: "PENDING" },
        after: { actionId, status: "DONE", evidence: text },
      },
      tx,
    );
    return updated;
  });
}

/** QA (o quien gestiona el riesgo o la revisión) anula una acción que ya no aplica, con motivo. */
export async function cancelAction(ctx: ServiceContext, actionId: string, reason: string) {
  const action = await ctx.db.qualityAction.findUnique({ where: { id: actionId } });
  if (!action) throw new ServiceError("not_found");
  if (action.status !== "PENDING") throw new ServiceError("invalid_state");
  const p = await loadParent(ctx, parentOf(action));
  if (!(await canCancel(ctx, p.kind))) throw new ServiceError("forbidden");
  const text = requireText(reason, "reason_required", 5);
  return ctx.db.$transaction(async (tx) => {
    const updated = await tx.qualityAction.update({
      where: { id: actionId },
      data: {
        status: "CANCELLED",
        evidence: text,
        completedAt: new Date(),
        completedById: ctx.actor.id,
      },
    });
    await logAudit(
      {
        ...auditBase(ctx),
        action: "quality.action.cancel",
        entityType: p.entityType,
        entityId: p.id,
        before: { actionId, status: "PENDING" },
        after: { actionId, status: "CANCELLED" },
        reason: text,
      },
      tx,
    );
    return updated;
  });
}
