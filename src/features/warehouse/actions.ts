"use server";

import { redirect } from "next/navigation";
import type {
  ExcursionDecision,
  ReceiptSource,
  RecallClass,
  RecallType,
  StorageAreaType,
} from "@prisma/client";
import { fail, type ActionResult } from "@/lib/result";
import { getServiceContext, runAction } from "@/server/action";
import { act, checked, field, optional } from "../quality/form";
import {
  createArea,
  importDataloggerCsv,
  recordManualReading,
  updateArea,
  type AreaInput,
} from "./areas";
import { assessExcursion, openDeviationFromExcursion } from "./excursions";
import { createProduct, updateProduct, type ProductInput } from "./products";
import { createReceipt, decideReceipt } from "./receipts";
import { confirmDelivery, createShipment, type ShipmentLineInput } from "./shipments";
import { createReturn, decideReturn, type ReturnDecision } from "./returns";
import { closeRecall, createRecall, notifyAuthority, updateRecallLine } from "./recalls";

const num = (fd: FormData, name: string) => {
  const raw = field(fd, name).replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
};
/** Selector Sí/No/— → boolean | null. */
const yesNo = (fd: FormData, name: string) => {
  const v = field(fd, name);
  return v === "yes" ? true : v === "no" ? false : null;
};
const password = (fd: FormData) => String(fd.get("password") ?? "");
const MAX_CSV = 2 * 1024 * 1024;

const AREAS = "/almacen/areas-sensores";
const ENV = "/almacen/temperatura-humedad";
const EXC = "/almacen/excursiones";
const PRODUCTS = "/mas/productos-registros";
const RECEIPTS = "/almacen/recepcion";
const SHIPMENTS = "/almacen/despacho-transporte";
const RETURNS = "/almacen/devoluciones";
const RECALLS = "/almacen/retiros";

const readArea = (fd: FormData): Omit<AreaInput, "code"> => ({
  name: field(fd, "name"),
  type: field(fd, "type") as StorageAreaType,
  location: optional(fd, "location"),
  tempMin: num(fd, "tempMin"),
  tempMax: num(fd, "tempMax"),
  humidityMin: num(fd, "humidityMin"),
  humidityMax: num(fd, "humidityMax"),
  sensorEquipmentId: optional(fd, "sensorEquipmentId"),
  responsibleId: field(fd, "responsibleId"),
});

export async function createAreaAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createArea(await getServiceContext(), { code: field(fd, "code"), ...readArea(fd) }),
  );
  if (!result.ok) return result;
  redirect(`${AREAS}/${result.data.id}`);
}

export async function updateAreaAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${AREAS}/${id}`, AREAS, "/almacen"], (ctx) =>
    updateArea(ctx, id, { ...readArea(fd), active: checked(fd, "active") }, field(fd, "reason")),
  );
}

export async function manualReadingAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const areaId = field(fd, "areaId");
  return act([`${AREAS}/${areaId}`, AREAS, ENV, EXC, "/almacen"], (ctx) =>
    recordManualReading(ctx, {
      areaId,
      readAt: field(fd, "readAt"),
      temperature: num(fd, "temperature"),
      humidity: num(fd, "humidity"),
    }),
  );
}

export async function importCsvAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const areaId = field(fd, "areaId");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("file_required", "File required");
  if (file.size > MAX_CSV) return fail("file_too_large", "File too large");
  const text = await file.text();
  return act([`${AREAS}/${areaId}`, AREAS, ENV, EXC, "/almacen"], (ctx) =>
    importDataloggerCsv(ctx, areaId, text),
  );
}

export async function assessExcursionAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${EXC}/${id}`, EXC, "/almacen"], (ctx) =>
    assessExcursion(ctx, id, {
      productImpact: field(fd, "productImpact"),
      affectedLots: optional(fd, "affectedLots"),
      decision: field(fd, "decision") as ExcursionDecision,
      password: password(fd),
    }),
  );
}

export async function excursionDeviationAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    openDeviationFromExcursion(await getServiceContext(), field(fd, "id"), field(fd, "processId")),
  );
  if (!result.ok) return result;
  redirect(`/calidad/desviaciones/${result.data.id}`);
}

const readProduct = (fd: FormData): Omit<ProductInput, "code"> => ({
  name: field(fd, "name"),
  presentation: optional(fd, "presentation"),
  storageCondition: optional(fd, "storageCondition"),
  requiresColdChain: checked(fd, "requiresColdChain"),
  sanitaryRegistration: optional(fd, "sanitaryRegistration"),
  registrationExpiry: optional(fd, "registrationExpiry"),
});

export async function createProductAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createProduct(await getServiceContext(), { code: field(fd, "code"), ...readProduct(fd) }),
  );
  if (!result.ok) return result;
  redirect(`${PRODUCTS}/${result.data.id}`);
}

export async function updateProductAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${PRODUCTS}/${id}`, PRODUCTS], (ctx) =>
    updateProduct(
      ctx,
      id,
      { ...readProduct(fd), active: checked(fd, "active") },
      field(fd, "reason"),
    ),
  );
}

export async function createReceiptAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createReceipt(await getServiceContext(), {
      source: field(fd, "source") as ReceiptSource,
      supplier: optional(fd, "supplier"),
      productId: field(fd, "productId"),
      lotNumber: field(fd, "lotNumber"),
      expiryDate: field(fd, "expiryDate"),
      manufacturingDate: optional(fd, "manufacturingDate"),
      quantity: num(fd, "quantity") ?? Number.NaN,
      unit: field(fd, "unit"),
      receivedAt: field(fd, "receivedAt"),
      areaId: optional(fd, "areaId"),
      arrivalTemperature: num(fd, "arrivalTemperature"),
      coldChainOk: yesNo(fd, "coldChainOk"),
      packagingOk: checked(fd, "packagingOk"),
      documentationOk: checked(fd, "documentationOk"),
      observations: optional(fd, "observations"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${RECEIPTS}/${result.data.id}`);
}

export async function decideReceiptAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${RECEIPTS}/${id}`, RECEIPTS, "/almacen", SHIPMENTS], (ctx) =>
    decideReceipt(ctx, id, {
      decision: field(fd, "decision") === "reject" ? "reject" : "release",
      comment: optional(fd, "comment"),
      password: password(fd),
    }),
  );
}

export async function createShipmentAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const lotIds = fd.getAll("lineLotId").map(String);
  const quantities = fd.getAll("lineQuantity").map((v) => Number(String(v).replace(",", ".")));
  const units = fd.getAll("lineUnit").map((v) => String(v).trim());
  const lines: ShipmentLineInput[] = lotIds
    .map((lotId, i) => ({ lotId, quantity: quantities[i] ?? Number.NaN, unit: units[i] ?? "" }))
    .filter((l) => l.lotId);
  const result = await runAction(async () =>
    createShipment(await getServiceContext(), {
      customer: field(fd, "customer"),
      destination: field(fd, "destination"),
      carrier: field(fd, "carrier"),
      shippedAt: field(fd, "shippedAt"),
      fefoJustification: optional(fd, "fefoJustification"),
      lines,
    }),
  );
  if (!result.ok) return result;
  redirect(`${SHIPMENTS}/${result.data.id}`);
}

export async function confirmDeliveryAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${SHIPMENTS}/${id}`, SHIPMENTS, "/almacen"], (ctx) =>
    confirmDelivery(ctx, id, {
      deliveredAt: field(fd, "deliveredAt"),
      temperatureOk: yesNo(fd, "temperatureOk"),
      notes: optional(fd, "notes"),
    }),
  );
}

export async function createReturnAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createReturn(await getServiceContext(), {
      customer: field(fd, "customer"),
      lotId: field(fd, "lotId"),
      quantity: num(fd, "quantity") ?? Number.NaN,
      unit: field(fd, "unit"),
      reason: field(fd, "reason"),
      receivedAt: field(fd, "receivedAt"),
      conditionOk: checked(fd, "conditionOk"),
      temperatureOk: yesNo(fd, "temperatureOk"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${RETURNS}/${result.data.id}`);
}

export async function decideReturnAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${RETURNS}/${id}`, RETURNS, "/almacen"], (ctx) =>
    decideReturn(ctx, id, {
      decision: field(fd, "decision") as ReturnDecision,
      comment: field(fd, "comment"),
      password: password(fd),
    }),
  );
}

export async function createRecallAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () =>
    createRecall(await getServiceContext(), {
      type: field(fd, "type") as RecallType,
      lotId: field(fd, "lotId"),
      reason: field(fd, "reason"),
      classification: field(fd, "classification") as RecallClass,
      coordinatorId: field(fd, "coordinatorId"),
    }),
  );
  if (!result.ok) return result;
  redirect(`${RECALLS}/${result.data.id}`);
}

export async function updateRecallLineAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const recallId = field(fd, "recallId");
  return act([`${RECALLS}/${recallId}`, RECALLS], (ctx) =>
    updateRecallLine(ctx, field(fd, "lineId"), {
      notified: checked(fd, "notified"),
      quantityRecovered: num(fd, "quantityRecovered") ?? 0,
    }),
  );
}

export async function notifyAuthorityAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${RECALLS}/${id}`, RECALLS], (ctx) => notifyAuthority(ctx, id));
}

export async function closeRecallAction(
  _p: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const id = field(fd, "id");
  return act([`${RECALLS}/${id}`, RECALLS, "/almacen"], (ctx) =>
    closeRecall(ctx, id, { conclusion: field(fd, "conclusion"), password: password(fd) }),
  );
}
