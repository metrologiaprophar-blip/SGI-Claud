"use server";

import { redirect } from "next/navigation";
import type { AuditType, ChecklistResult, FindingType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field, optional } from "../quality/form";
import { CHECKLIST_TEMPLATE_KEYS, type ChecklistTemplate } from "./checklists";
import {
  addChecklistItem,
  addFinding,
  cancelAudit,
  closeAudit,
  createAudit,
  issueReport,
  recordChecklistResult,
  startAudit,
} from "./service";

const BASE = "/auditorias/plan-anual";
const paths = (id: string) => [`${BASE}/${id}`, BASE, "/auditorias"];
const password = (fd: FormData) => String(fd.get("password") ?? "");

export async function createAuditAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const template = field(fd, "template");
  const result = await runAction(async () =>
    createAudit(await getServiceContext(), {
      type: field(fd, "type") as AuditType,
      title: field(fd, "title"),
      scope: field(fd, "scope"),
      standards: fd.getAll("standards").map(String),
      processId: optional(fd, "processId"),
      partnerId: optional(fd, "partnerId"),
      authority: optional(fd, "authority"),
      plannedDate: field(fd, "plannedDate"),
      leadAuditorId: field(fd, "leadAuditorId"),
      auditTeam: optional(fd, "auditTeam"),
      template: (CHECKLIST_TEMPLATE_KEYS as string[]).includes(template)
        ? (template as ChecklistTemplate)
        : null,
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function startAuditAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => startAudit(ctx, id));
}

export async function addChecklistItemAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    addChecklistItem(ctx, id, {
      section: field(fd, "section"),
      requirement: field(fd, "requirement"),
      reference: optional(fd, "reference"),
    }),
  );
}

export async function checklistResultAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    recordChecklistResult(ctx, field(fd, "itemId"), {
      result: field(fd, "result") as ChecklistResult,
      notes: optional(fd, "notes"),
    }),
  );
}

export async function addFindingAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    addFinding(ctx, id, {
      type: field(fd, "type") as FindingType,
      requirement: optional(fd, "requirement"),
      description: field(fd, "description"),
      evidence: optional(fd, "evidence"),
    }),
  );
}

export async function issueReportAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    issueReport(ctx, id, {
      performedAt: field(fd, "performedAt"),
      conclusion: field(fd, "conclusion"),
      password: password(fd),
    }),
  );
}

export async function closeAuditAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    closeAudit(ctx, id, { comment: optional(fd, "comment"), password: password(fd) }),
  );
}

export async function cancelAuditAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => cancelAudit(ctx, id, field(fd, "reason")));
}
