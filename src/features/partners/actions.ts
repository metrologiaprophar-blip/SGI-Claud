"use server";

import { redirect } from "next/navigation";
import type { PartnerType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import { EVALUATION_CRITERIA, type CriterionScore } from "./rules";
import {
  createPartner,
  evaluatePartner,
  suspendPartner,
  updatePartner,
  type PartnerInput,
} from "./service";

const BASE = "/mas/proveedores-clientes";
const password = (fd: FormData) => String(fd.get("password") ?? "");

const readPartner = (fd: FormData): Omit<PartnerInput, "type"> => ({
  name: field(fd, "name"),
  category: optional(fd, "category"),
  taxId: optional(fd, "taxId"),
  country: optional(fd, "country"),
  contact: optional(fd, "contact"),
  email: optional(fd, "email"),
  phone: optional(fd, "phone"),
  critical: checked(fd, "critical"),
  licenseNumber: optional(fd, "licenseNumber"),
  licenseExpiry: optional(fd, "licenseExpiry"),
});

export async function createPartnerAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createPartner(await getServiceContext(), {
      type: field(fd, "type") as PartnerType,
      ...readPartner(fd),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function updatePartnerAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    updatePartner(ctx, id, readPartner(fd), field(fd, "reason")),
  );
}

/** Criterios: campos weight_<clave> y score_<clave>; los que se dejan vacíos no se evalúan. */
export async function evaluatePartnerAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  const criteria: CriterionScore[] = EVALUATION_CRITERIA.flatMap((key) => {
    const score = field(fd, `score_${key}`);
    if (score === "") return [];
    return [
      {
        key,
        weight: Number(field(fd, `weight_${key}`) || 0),
        score: Number(score.replace(",", ".")),
      },
    ];
  });
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    evaluatePartner(ctx, id, {
      evaluatedAt: field(fd, "evaluatedAt"),
      criteria,
      comments: optional(fd, "comments"),
      password: password(fd),
    }),
  );
}

export async function suspendPartnerAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    suspendPartner(ctx, id, { reason: field(fd, "reason"), password: password(fd) }),
  );
}
