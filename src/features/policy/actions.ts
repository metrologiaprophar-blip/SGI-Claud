"use server";

import type { ActionResult } from "@/lib/result";
import { act, field, optional } from "../quality/form";
import { approvePolicy, createPolicyDraft, updatePolicyDraft, type PolicyInput } from "./service";

const PATH = ["/sgi/politica", "/sgi"];

const read = (fd: FormData): PolicyInput => ({
  title: field(fd, "title"),
  content: field(fd, "content"),
  objectives: optional(fd, "objectives"),
  changeSummary: optional(fd, "changeSummary"),
});

export async function savePolicyDraftAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(PATH, (ctx) =>
    id ? updatePolicyDraft(ctx, id, read(fd)) : createPolicyDraft(ctx, read(fd)),
  );
}

export async function approvePolicyAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(PATH, (ctx) => approvePolicy(ctx, id, String(fd.get("password") ?? "")));
}
