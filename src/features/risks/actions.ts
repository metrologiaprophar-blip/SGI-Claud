"use server";

import { redirect } from "next/navigation";
import type { AssessmentKind, RiskCategory, RiskStatus, RiskTreatment } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, field, optional } from "../quality/form";
import { createRisk, reassessRisk, setRiskStatus, updateRisk } from "./service";

const BASE = "/sgi/riesgos";
const int = (fd: FormData, name: string) => Number.parseInt(field(fd, name), 10);

const readCommon = (fd: FormData) => ({
  title: field(fd, "title"),
  category: field(fd, "category") as RiskCategory,
  hazard: field(fd, "hazard"),
  effect: field(fd, "effect"),
  currentControls: optional(fd, "currentControls"),
  treatment: field(fd, "treatment") as RiskTreatment,
  ownerId: field(fd, "ownerId"),
  reviewDate: optional(fd, "reviewDate"),
});

export async function createRiskAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createRisk(await getServiceContext(), {
      ...readCommon(fd),
      processId: field(fd, "processId"),
      severity: int(fd, "severity"),
      probability: int(fd, "probability"),
      detectability: int(fd, "detectability"),
      rationale: field(fd, "rationale"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function updateRiskAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    updateRisk(ctx, id, readCommon(fd), field(fd, "reason")),
  );
}

export async function reassessRiskAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE, "/sgi"], (ctx) =>
    reassessRisk(ctx, id, {
      kind: (field(fd, "kind") === "RESIDUAL" ? "RESIDUAL" : "REASSESSMENT") as Exclude<
        AssessmentKind,
        "INITIAL"
      >,
      severity: int(fd, "severity"),
      probability: int(fd, "probability"),
      detectability: int(fd, "detectability"),
      rationale: field(fd, "rationale"),
    }),
  );
}

export async function riskStatusAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  const status = (field(fd, "status") === "CLOSED" ? "CLOSED" : "MONITORING") as Exclude<
    RiskStatus,
    "OPEN"
  >;
  return act([`${BASE}/${id}`, BASE, "/sgi"], (ctx) =>
    setRiskStatus(ctx, id, status, field(fd, "reason")),
  );
}
