"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field, optional } from "../quality/form";
import { BATCH_CHECKLIST, type ChecklistAnswer } from "./rules";
import { createBatchRecord, decideBatch, saveBatchReview, submitBatchRecord } from "./service";

const BASE = "/produccion/liberacion-lotes";
const paths = (id: string) => [`${BASE}/${id}`, BASE, "/produccion"];
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};

export async function createBatchAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createBatchRecord(await getServiceContext(), {
      productId: field(fd, "productId"),
      lotNumber: field(fd, "lotNumber"),
      manufacturedAt: field(fd, "manufacturedAt"),
      expiryDate: field(fd, "expiryDate"),
      batchSize: num(fd, "batchSize") ?? Number.NaN,
      unit: field(fd, "unit"),
      theoreticalYield: num(fd, "theoreticalYield") ?? Number.NaN,
      yieldMin: num(fd, "yieldMin"),
      yieldMax: num(fd, "yieldMax"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function saveBatchReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  const checklist = BATCH_CHECKLIST.map((key) => ({
    key,
    result: (field(fd, `r_${key}`) || null) as ChecklistAnswer | null,
    comment: optional(fd, `c_${key}`),
  }));
  return act(paths(id), (ctx) =>
    saveBatchReview(ctx, id, {
      actualYield: num(fd, "actualYield"),
      checklist,
      notes: optional(fd, "notes"),
    }),
  );
}

export async function submitBatchAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => submitBatchRecord(ctx, id, String(fd.get("password") ?? "")));
}

export async function decideBatchAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  const d = field(fd, "decision");
  return act([...paths(id), "/almacen"], (ctx) =>
    decideBatch(ctx, id, {
      decision: d === "reject" ? "reject" : d === "return" ? "return" : "release",
      comment: optional(fd, "comment"),
      password: String(fd.get("password") ?? ""),
    }),
  );
}
