"use server";

import { redirect } from "next/navigation";
import type { IndicatorDirection, IndicatorFrequency, IndicatorSource } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import {
  createIndicator,
  recordMeasurement,
  updateIndicator,
  type IndicatorInput,
} from "./service";

const BASE = "/sgi/indicadores";
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};

const read = (fd: FormData): Omit<IndicatorInput, "code"> => ({
  name: field(fd, "name"),
  objective: optional(fd, "objective"),
  processId: field(fd, "processId"),
  standards: fd.getAll("standards").map(String),
  unit: field(fd, "unit"),
  formula: field(fd, "formula"),
  frequency: field(fd, "frequency") as IndicatorFrequency,
  direction: field(fd, "direction") as IndicatorDirection,
  target: num(fd, "target") ?? Number.NaN,
  warning: num(fd, "warning"),
  source: (field(fd, "source") || "MANUAL") as IndicatorSource,
  ownerId: field(fd, "ownerId"),
});

export async function createIndicatorAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createIndicator(await getServiceContext(), { code: field(fd, "code"), ...read(fd) }),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/${result.data.id}`);
}

export async function updateIndicatorAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    updateIndicator(ctx, id, { ...read(fd), active: checked(fd, "active") }, field(fd, "reason")),
  );
}

export async function recordMeasurementAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE, "/sgi"], (ctx) =>
    recordMeasurement(ctx, id, {
      period: field(fd, "period"),
      value: num(fd, "value") ?? Number.NaN,
      comment: optional(fd, "comment"),
      reason: optional(fd, "reason"),
    }),
  );
}
