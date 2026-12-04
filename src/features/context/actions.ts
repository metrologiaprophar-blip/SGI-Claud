"use server";

import type { PartyType, SwotType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { act, checked, field, optional } from "../quality/form";
import {
  createIssue,
  createParty,
  updateIssue,
  updateParty,
  type IssueInput,
  type PartyInput,
} from "./service";

const PATH = ["/sgi/contexto", "/sgi"];

const readIssue = (fd: FormData): IssueInput => ({
  type: field(fd, "type") as SwotType,
  description: field(fd, "description"),
  impact: optional(fd, "impact"),
  processId: optional(fd, "processId"),
  standards: fd.getAll("standards").map(String),
});

const readParty = (fd: FormData): PartyInput => ({
  name: field(fd, "name"),
  type: field(fd, "type") as PartyType,
  needs: field(fd, "needs"),
  expectations: optional(fd, "expectations"),
  response: optional(fd, "response"),
  monitoring: optional(fd, "monitoring"),
  standards: fd.getAll("standards").map(String),
});

export async function saveIssueAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(PATH, (ctx) =>
    id
      ? updateIssue(ctx, id, { ...readIssue(fd), active: checked(fd, "active") })
      : createIssue(ctx, readIssue(fd)),
  );
}

export async function savePartyAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(PATH, (ctx) =>
    id
      ? updateParty(ctx, id, { ...readParty(fd), active: checked(fd, "active") })
      : createParty(ctx, readParty(fd)),
  );
}
