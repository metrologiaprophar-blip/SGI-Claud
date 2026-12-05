"use server";

import type { CleanroomGrade, EmTestType } from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { act, checked, field, optional } from "../quality/form";
import { createPoint, recordResult, updatePoint, type PointInput } from "./service";

const BASE = "/produccion/monitoreo-ambiental";
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};

const read = (fd: FormData): Omit<PointInput, "code"> => ({
  name: field(fd, "name"),
  room: field(fd, "room"),
  grade: field(fd, "grade") as CleanroomGrade,
  testType: field(fd, "testType") as EmTestType,
  alertLimit: num(fd, "alertLimit"),
  actionLimit: num(fd, "actionLimit"),
  processId: field(fd, "processId"),
});

export async function createPointAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([BASE, "/produccion"], (ctx) =>
    createPoint(ctx, { code: field(fd, "code"), ...read(fd) }),
  );
}

export async function updatePointAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/${id}`, BASE], (ctx) =>
    updatePoint(ctx, id, { ...read(fd), active: checked(fd, "active") }, field(fd, "reason")),
  );
}

export async function recordResultAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const pointId = field(fd, "pointId");
  return act([`${BASE}/${pointId}`, BASE, "/produccion", "/calidad/desviaciones"], (ctx) =>
    recordResult(ctx, pointId, {
      sampledAt: field(fd, "sampledAt"),
      value: num(fd, "value") ?? Number.NaN,
      comment: optional(fd, "comment"),
    }),
  );
}
