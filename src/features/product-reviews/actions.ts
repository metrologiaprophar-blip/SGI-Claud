"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field } from "../quality/form";
import { APQR_SECTIONS } from "../reviews/sections";
import {
  cancelProductReview,
  createProductReview,
  decideProductReview,
  refreshProductSnapshot,
  saveProductReview,
  submitProductReview,
} from "./service";

const BASE = "/calidad/revision-anual-producto";
const paths = (id: string) => [`${BASE}/${id}`, BASE];

export async function createProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createProductReview(await getServiceContext(), {
      productId: field(fd, "productId"),
      year: Number.parseInt(field(fd, "year"), 10),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function saveProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    saveProductReview(
      ctx,
      id,
      Object.fromEntries(APQR_SECTIONS.map((k) => [k, field(fd, `s_${k}`)])),
    ),
  );
}

export async function refreshProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => refreshProductSnapshot(ctx, id));
}

export async function submitProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => submitProductReview(ctx, id, String(fd.get("password") ?? "")));
}

export async function decideProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    decideProductReview(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: field(fd, "comment") || null,
      password: String(fd.get("password") ?? ""),
    }),
  );
}

export async function cancelProductReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => cancelProductReview(ctx, id, field(fd, "reason")));
}
