"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field } from "../quality/form";
import { REVIEW_INPUTS, REVIEW_OUTPUTS } from "./sections";
import {
  cancelReview,
  createReview,
  decideReview,
  refreshReviewSnapshot,
  saveReview,
  submitReview,
} from "./service";

const BASE = "/sgi/revision-direccion";
const paths = (id: string) => [`${BASE}/${id}`, BASE, "/sgi"];
const texts = (fd: FormData, keys: readonly string[], prefix: string) =>
  Object.fromEntries(keys.map((k) => [k, field(fd, `${prefix}_${k}`)]));

export async function createReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createReview(await getServiceContext(), {
      title: field(fd, "title"),
      periodFrom: field(fd, "periodFrom"),
      periodTo: field(fd, "periodTo"),
      meetingDate: field(fd, "meetingDate"),
      participants: field(fd, "participants"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function saveReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    saveReview(ctx, id, {
      inputs: texts(fd, REVIEW_INPUTS, "in"),
      outputs: texts(fd, REVIEW_OUTPUTS, "out"),
    }),
  );
}

export async function refreshReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => refreshReviewSnapshot(ctx, id));
}

export async function submitReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => submitReview(ctx, id, String(fd.get("password") ?? "")));
}

export async function decideReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    decideReview(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: field(fd, "comment") || null,
      password: String(fd.get("password") ?? ""),
    }),
  );
}

export async function cancelReviewAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => cancelReview(ctx, id, field(fd, "reason")));
}
