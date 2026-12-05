"use server";

import { redirect } from "next/navigation";
import type { LabConclusion, LabResultType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field, optional } from "../quality/form";
import {
  closeLabInvestigation,
  completePhase1,
  completePhase2,
  createLabInvestigation,
} from "./service";

const BASE = "/calidad/oos-oot";
const paths = (id: string) => [`${BASE}/${id}`, BASE];
const password = (fd: FormData) => String(fd.get("password") ?? "");
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};

export async function createLabAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createLabInvestigation(await getServiceContext(), {
      type: (field(fd, "type") === "OOT" ? "OOT" : "OOS") as LabResultType,
      productId: optional(fd, "productId"),
      lotId: optional(fd, "lotId"),
      sampleRef: optional(fd, "sampleRef"),
      test: field(fd, "test"),
      method: optional(fd, "method"),
      specification: field(fd, "specification"),
      lowerLimit: num(fd, "lowerLimit"),
      upperLimit: num(fd, "upperLimit"),
      result: num(fd, "result") ?? Number.NaN,
      unit: field(fd, "unit"),
      analystId: field(fd, "analystId"),
      equipmentId: optional(fd, "equipmentId"),
      detectedAt: field(fd, "detectedAt"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function phase1Action(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    completePhase1(ctx, id, {
      findings: field(fd, "findings"),
      labError: field(fd, "labError") === "yes",
      retestResults: optional(fd, "retestResults"),
      processId: optional(fd, "processId"),
      password: password(fd),
    }),
  );
}

export async function phase2Action(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    completePhase2(ctx, id, {
      findings: field(fd, "findings"),
      rootCause: field(fd, "rootCause"),
      conclusion: field(fd, "conclusion") as LabConclusion,
      password: password(fd),
    }),
  );
}

export async function closeLabAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([...paths(id), "/produccion/liberacion-lotes"], (ctx) =>
    closeLabInvestigation(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: optional(fd, "comment"),
      password: password(fd),
    }),
  );
}
