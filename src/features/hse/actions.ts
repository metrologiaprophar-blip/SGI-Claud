"use server";

import { redirect } from "next/navigation";
import type {
  ComplianceStatus,
  ControlType,
  DrillResult,
  EmergencyType,
  HazardType,
  IncidentType,
  InjurySeverity,
  OperatingCondition,
  ParticipationType,
  PpeCategory,
  WasteCategory,
  WasteDisposal,
} from "@prisma/client";
import type { ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import {
  createAspect,
  createLegalRequirement,
  createWaste,
  deliverWaste,
  evaluateLegalRequirement,
  updateAspect,
  updateLegalRequirement,
  type AspectInput,
  type LegalInput,
} from "./environment";
import {
  acknowledgePpe,
  answerParticipation,
  assignIncident,
  cancelDrill,
  closeIncident,
  createDrill,
  createHazard,
  createParticipation,
  createPpeItem,
  deliverPpe,
  recordDrill,
  reportIncident,
  reportIncidentToAuthority,
  submitIncidentInvestigation,
  updateHazard,
  type HazardInput,
} from "./ohs";

const BASE = "/ambiente-sst";
const password = (fd: FormData) => String(fd.get("password") ?? "");
const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};
const int = (fd: FormData, name: string) => {
  const n = num(fd, name);
  return n === null || Number.isNaN(n) ? n : Math.round(n);
};

// ── Aspectos
const readAspect = (fd: FormData): AspectInput => ({
  processId: field(fd, "processId"),
  activity: field(fd, "activity"),
  aspect: field(fd, "aspect"),
  impact: field(fd, "impact"),
  condition: field(fd, "condition") as OperatingCondition,
  frequency: int(fd, "frequency") ?? 0,
  severity: int(fd, "severity") ?? 0,
  legalRequirement: checked(fd, "legalRequirement"),
  controls: optional(fd, "controls"),
  ownerId: field(fd, "ownerId"),
});

export async function saveAspectAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/aspectos-impactos`, BASE], (ctx) =>
    id
      ? updateAspect(
          ctx,
          id,
          { ...readAspect(fd), active: checked(fd, "active") },
          field(fd, "reason"),
        )
      : createAspect(ctx, readAspect(fd)),
  );
}

// ── Matriz legal
const readLegal = (fd: FormData): LegalInput => ({
  title: field(fd, "title"),
  issuer: field(fd, "issuer"),
  reference: optional(fd, "reference"),
  requirement: field(fd, "requirement"),
  standards: fd.getAll("standards").map(String),
  processId: optional(fd, "processId"),
  responsibleId: field(fd, "responsibleId"),
});

export async function createLegalAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createLegalRequirement(await getServiceContext(), readLegal(fd)),
  );
  if (!result.ok) return result;
  redirect(`${BASE}/matriz-legal/${result.data.id}`);
}

export async function updateLegalAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/matriz-legal/${id}`, `${BASE}/matriz-legal`], (ctx) =>
    updateLegalRequirement(
      ctx,
      id,
      { ...readLegal(fd), active: checked(fd, "active") },
      field(fd, "reason"),
    ),
  );
}

export async function evaluateLegalAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/matriz-legal/${id}`, `${BASE}/matriz-legal`, BASE], (ctx) =>
    evaluateLegalRequirement(ctx, id, {
      evaluatedAt: field(fd, "evaluatedAt"),
      status: field(fd, "status") as Exclude<ComplianceStatus, "NOT_EVALUATED">,
      evidence: field(fd, "evidence"),
      actions: optional(fd, "actions"),
    }),
  );
}

// ── Residuos
export async function createWasteAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/residuos`, BASE], (ctx) =>
    createWaste(ctx, {
      category: field(fd, "category") as WasteCategory,
      description: field(fd, "description"),
      source: field(fd, "source"),
      quantity: num(fd, "quantity") ?? Number.NaN,
      unit: field(fd, "unit"),
      generatedAt: field(fd, "generatedAt"),
    }),
  );
}

export async function deliverWasteAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/residuos`, BASE], (ctx) =>
    deliverWaste(ctx, field(fd, "id"), {
      deliveredAt: field(fd, "deliveredAt"),
      disposal: field(fd, "disposal") as WasteDisposal,
      managerId: optional(fd, "managerId"),
      manifestNumber: optional(fd, "manifestNumber"),
      certificate: optional(fd, "certificate"),
    }),
  );
}

// ── Simulacros
export async function createDrillAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/emergencias`, BASE], (ctx) =>
    createDrill(ctx, {
      type: field(fd, "type") as EmergencyType,
      scenario: field(fd, "scenario"),
      area: field(fd, "area"),
      plannedDate: field(fd, "plannedDate"),
      targetMinutes: num(fd, "targetMinutes"),
      coordinatorId: field(fd, "coordinatorId"),
    }),
  );
}

export async function recordDrillAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/emergencias`, BASE], (ctx) =>
    recordDrill(ctx, field(fd, "id"), {
      executedAt: field(fd, "executedAt"),
      participants: int(fd, "participants") ?? 0,
      responseMinutes: num(fd, "responseMinutes"),
      result: field(fd, "result") as DrillResult,
      observations: field(fd, "observations"),
      improvements: optional(fd, "improvements"),
    }),
  );
}

export async function cancelDrillAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/emergencias`], (ctx) =>
    cancelDrill(ctx, field(fd, "id"), field(fd, "reason")),
  );
}

// ── IPERC
const readHazard = (fd: FormData): HazardInput => ({
  processId: field(fd, "processId"),
  activity: field(fd, "activity"),
  routine: field(fd, "routine") !== "no",
  hazardType: field(fd, "hazardType") as HazardType,
  hazard: field(fd, "hazard"),
  risk: field(fd, "risk"),
  probability: int(fd, "probability") ?? 0,
  severity: int(fd, "severity") ?? 0,
  existingControls: optional(fd, "existingControls"),
  controlType: (field(fd, "controlType") || null) as ControlType | null,
  proposedControls: optional(fd, "proposedControls"),
  residualProbability: int(fd, "residualProbability"),
  residualSeverity: int(fd, "residualSeverity"),
  ownerId: field(fd, "ownerId"),
});

export async function saveHazardAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${BASE}/iperc`, BASE], (ctx) =>
    id
      ? updateHazard(
          ctx,
          id,
          { ...readHazard(fd), active: checked(fd, "active") },
          field(fd, "reason"),
        )
      : createHazard(ctx, readHazard(fd)),
  );
}

// ── Incidentes
const INC = `${BASE}/incidentes-accidentes`;
const incPaths = (id: string) => [`${INC}/${id}`, INC, BASE];

export async function reportIncidentAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    reportIncident(await getServiceContext(), {
      type: field(fd, "type") as IncidentType,
      occurredAt: field(fd, "occurredAt"),
      location: field(fd, "location"),
      processId: field(fd, "processId"),
      description: field(fd, "description"),
      affectedPerson: optional(fd, "affectedPerson"),
      severity: field(fd, "severity") as InjurySeverity,
      lostDays: int(fd, "lostDays"),
      immediateActions: optional(fd, "immediateActions"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${INC}/${result.data.id}`);
}

export async function assignIncidentAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(incPaths(id), (ctx) => assignIncident(ctx, id, field(fd, "investigatorId")));
}

export async function incidentAuthorityAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(incPaths(id), (ctx) => reportIncidentToAuthority(ctx, id, field(fd, "reportedAt")));
}

export async function investigateIncidentAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(incPaths(id), (ctx) =>
    submitIncidentInvestigation(ctx, id, {
      immediateCauses: field(fd, "immediateCauses"),
      rootCause: field(fd, "rootCause"),
      lessons: optional(fd, "lessons"),
      password: password(fd),
    }),
  );
}

export async function closeIncidentAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act(incPaths(id), (ctx) =>
    closeIncident(ctx, id, {
      decision: field(fd, "decision") === "return" ? "return" : "approve",
      comment: optional(fd, "comment"),
      password: password(fd),
    }),
  );
}

// ── EPP
export async function createPpeItemAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/epp`], (ctx) =>
    createPpeItem(ctx, {
      code: field(fd, "code"),
      name: field(fd, "name"),
      category: field(fd, "category") as PpeCategory,
      standardRef: optional(fd, "standardRef"),
      replacementMonths: int(fd, "replacementMonths"),
    }),
  );
}

export async function deliverPpeAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/epp`, BASE], (ctx) =>
    deliverPpe(ctx, {
      itemId: field(fd, "itemId"),
      userIds: fd.getAll("userIds").map(String),
      quantity: int(fd, "quantity") ?? 0,
      size: optional(fd, "size"),
      deliveredAt: field(fd, "deliveredAt"),
    }),
  );
}

export async function acknowledgePpeAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/epp`, BASE], (ctx) => acknowledgePpe(ctx, field(fd, "id"), password(fd)));
}

// ── Participación
export async function createParticipationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/consulta-participacion`, BASE], (ctx) =>
    createParticipation(ctx, {
      type: field(fd, "type") as ParticipationType,
      title: field(fd, "title"),
      heldAt: field(fd, "heldAt"),
      participants: optional(fd, "participants"),
      summary: field(fd, "summary"),
      agreements: optional(fd, "agreements"),
    }),
  );
}

export async function answerParticipationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  return act([`${BASE}/consulta-participacion`, BASE], (ctx) =>
    answerParticipation(ctx, field(fd, "id"), field(fd, "response")),
  );
}
