"use server";

import { redirect } from "next/navigation";
import type { Classification, ComplaintCategory, ComplaintChannel } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import {
  cancelComplaint,
  closeComplaint,
  createComplaint,
  reportComplaintToAuthority,
  saveComplaintInvestigation,
  submitComplaint,
  triageComplaint,
} from "./service";

const BASE = "/calidad/quejas";
const paths = (id: string) => [`${BASE}/${id}`, BASE];
const password = (fd: FormData) => String(fd.get("password") ?? "");
const yesNo = (fd: FormData, name: string) => {
  const v = field(fd, name);
  return v === "yes" ? true : v === "no" ? false : null;
};

export async function createComplaintAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createComplaint(await getServiceContext(), {
      receivedAt: field(fd, "receivedAt"),
      channel: field(fd, "channel") as ComplaintChannel,
      complainant: field(fd, "complainant"),
      contact: optional(fd, "contact"),
      productId: optional(fd, "productId"),
      lotNumber: optional(fd, "lotNumber"),
      category: field(fd, "category") as ComplaintCategory,
      description: field(fd, "description"),
      sampleReceived: checked(fd, "sampleReceived"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function triageComplaintAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    triageComplaint(ctx, id, {
      classification: field(fd, "classification") as Classification,
      investigatorId: field(fd, "investigatorId"),
      dueDate: field(fd, "dueDate"),
    }),
  );
}

export async function cancelComplaintAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => cancelComplaint(ctx, id, field(fd, "reason")));
}

export async function saveComplaintInvestigationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    saveComplaintInvestigation(ctx, id, {
      investigation: field(fd, "investigation"),
      rootCause: optional(fd, "rootCause"),
      justified: yesNo(fd, "justified"),
      response: optional(fd, "response"),
    }),
  );
}

export async function submitComplaintAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => submitComplaint(ctx, id, password(fd)));
}

export async function reportComplaintAuthorityAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) => reportComplaintToAuthority(ctx, id));
}

export async function closeComplaintAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(paths(id), (ctx) =>
    closeComplaint(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: optional(fd, "comment"),
      password: password(fd),
    }),
  );
}
