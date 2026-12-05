"use server";

import { redirect } from "next/navigation";
import type { ValidationType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field, optional } from "../quality/form";
import {
  approveProtocol,
  cancelValidation,
  createValidation,
  decideReport,
  recordExecution,
} from "./service";

const BASE = "/produccion/validaciones";
const paths = (id: string) => [`${BASE}/${id}`, BASE, "/produccion"];
const password = (fd: FormData) => String(fd.get("password") ?? "");
const int = (fd: FormData, name: string) => {
  const raw = field(fd, name);
  return raw === "" ? null : Number.parseInt(raw, 10);
};

export async function createValidationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createValidation(await getServiceContext(), {
      type: field(fd, "type") as ValidationType,
      title: field(fd, "title"),
      scope: field(fd, "scope"),
      productId: optional(fd, "productId"),
      processId: field(fd, "processId"),
      systemOrEquipment: optional(fd, "systemOrEquipment"),
      gampCategory: int(fd, "gampCategory"),
      protocolRef: field(fd, "protocolRef"),
      acceptanceCriteria: field(fd, "acceptanceCriteria"),
      revalidationMonths: int(fd, "revalidationMonths"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function approveProtocolAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => approveProtocol(ctx, id, password(fd)));
}

export async function recordExecutionAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    recordExecution(ctx, id, {
      executedAt: field(fd, "executedAt"),
      results: field(fd, "results"),
      deviationsSummary: optional(fd, "deviationsSummary"),
      conclusion: field(fd, "conclusion"),
      passed: field(fd, "passed") === "yes",
      password: password(fd),
    }),
  );
}

export async function decideReportAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    decideReport(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: optional(fd, "comment"),
      password: password(fd),
    }),
  );
}

export async function cancelValidationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => cancelValidation(ctx, id, field(fd, "reason")));
}
