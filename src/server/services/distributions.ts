import "server-only";
import type { z } from "zod";
import { DISTRIBUTION_STATUS_LABELS, asDistributionStatus, canEditDistributions, canSeeDistributions } from "@/lib/distributions";
import { formatDate } from "@/lib/dates";
import type { distributionCreateSchema, distributionUpdateSchema } from "@/lib/masterdata-schemas";
import type { SessionUser } from "../auth/session";
import { audit } from "../audit";
import { db } from "../db";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { publishChange } from "../events";

export const distributionSelect = {
  id: true,
  name: true,
  orderNumber: true,
  startDate: true,
  endDate: true,
  dueDate: true,
  status: true,
  siteId: true,
  note: true,
  doneAt: true,
  version: true,
  updatedAt: true,
  site: { select: { id: true, name: true, color: true } },
} as const;

/** Alle offenen Verteilungen und die erledigten der letzten `doneDays` Tage */
export async function listDistributions(doneDays = 90) {
  const since = new Date(Date.now() - doneDays * 86_400_000);
  return db.distribution.findMany({
    where: { OR: [{ status: { not: "DONE" } }, { doneAt: { gte: since } }, { doneAt: null, status: "DONE" }] },
    select: distributionSelect,
    orderBy: [{ dueDate: "asc" }, { startDate: "asc" }, { name: "asc" }],
  });
}

export function assertCanSee(user: SessionUser) {
  if (!canSeeDistributions(user)) throw forbidden("Der Verteilerbau ist für Ihr Konto nicht freigegeben.");
}
function assertCanEdit(user: SessionUser) {
  if (!canEditDistributions(user)) throw forbidden("Verteilungen anlegen und bearbeiten dürfen nur freigegebene Einteiler.");
}

async function assertSite(siteId: string | null | undefined) {
  if (!siteId) return;
  const site = await db.site.findUnique({ where: { id: siteId }, select: { id: true } });
  if (!site) throw badRequest("Die gewählte Baustelle gibt es nicht mehr.");
}

const fmt = (v: string | null | undefined) => (v ? formatDate(v) : "–");

export async function createDistribution(user: SessionUser, input: z.infer<typeof distributionCreateSchema>) {
  assertCanEdit(user);
  await assertSite(input.siteId);
  const d = await db.$transaction(async (tx) => {
    const created = await tx.distribution.create({
      data: { ...input, doneAt: input.status === "DONE" ? new Date() : null },
      select: distributionSelect,
    });
    await audit(tx, {
      userId: user.id,
      action: "distribution.create",
      entityType: "Distribution",
      entityId: created.id,
      summary: `Verteilung „${created.name}“ angelegt (${fmt(created.startDate)}–${fmt(created.endDate)}, Fixtermin ${fmt(created.dueDate)})`,
    });
    return created;
  });
  publishChange({ scope: "distributions", userId: user.id });
  return d;
}

export async function updateDistribution(user: SessionUser, id: string, input: z.infer<typeof distributionUpdateSchema>) {
  assertCanSee(user);
  const { version, ...fields } = input;
  const keys = Object.keys(fields).filter((k) => fields[k as keyof typeof fields] !== undefined);
  // Mitarbeiter mit Freigabe dürfen nur den Status ändern
  if (keys.some((k) => k !== "status")) assertCanEdit(user);
  if (fields.siteId !== undefined) await assertSite(fields.siteId);

  const d = await db.$transaction(async (tx) => {
    const current = await tx.distribution.findUnique({ where: { id } });
    if (!current) throw notFound("Die Verteilung gibt es nicht mehr.");
    if (current.version !== version) throw conflict();
    const start = fields.startDate !== undefined ? fields.startDate : current.startDate;
    const end = fields.endDate !== undefined ? fields.endDate : current.endDate;
    if (start && end && start > end) throw badRequest("Das Ende darf nicht vor dem Beginn liegen.");

    const statusChanged = fields.status !== undefined && fields.status !== current.status;
    const updated = await tx.distribution.update({
      where: { id },
      data: {
        ...fields,
        ...(statusChanged ? { doneAt: fields.status === "DONE" ? new Date() : null } : {}),
        version: { increment: 1 },
      },
      select: distributionSelect,
    });
    const changes: string[] = [];
    if (statusChanged) changes.push(`Status → ${DISTRIBUTION_STATUS_LABELS[asDistributionStatus(fields.status!)]}`);
    if (fields.name !== undefined && fields.name !== current.name) changes.push(`Name → ${fields.name}`);
    if ((fields.startDate !== undefined && fields.startDate !== current.startDate) || (fields.endDate !== undefined && fields.endDate !== current.endDate))
      changes.push(`Zeitraum → ${fmt(start)}–${fmt(end)}`);
    if (fields.dueDate !== undefined && fields.dueDate !== current.dueDate) changes.push(`Fixtermin → ${fmt(fields.dueDate)}`);
    if (fields.orderNumber !== undefined && fields.orderNumber !== current.orderNumber) changes.push(`Projekt-Nr. → ${fields.orderNumber ?? "–"}`);
    if (fields.siteId !== undefined && fields.siteId !== current.siteId) changes.push("Baustelle geändert");
    if (fields.note !== undefined && fields.note !== current.note) changes.push("Notiz geändert");
    await audit(tx, {
      userId: user.id,
      action: statusChanged && keys.length === 1 ? "distribution.status" : "distribution.update",
      entityType: "Distribution",
      entityId: id,
      summary: `Verteilung „${current.name}“ geändert${changes.length ? ": " + changes.join(", ") : ""}`,
    });
    return updated;
  });
  publishChange({ scope: "distributions", userId: user.id });
  return d;
}

export async function deleteDistribution(user: SessionUser, id: string, version: number) {
  assertCanEdit(user);
  await db.$transaction(async (tx) => {
    const current = await tx.distribution.findUnique({ where: { id } });
    if (!current) throw notFound("Die Verteilung gibt es nicht mehr.");
    if (current.version !== version) throw conflict();
    await tx.distribution.delete({ where: { id } });
    await audit(tx, {
      userId: user.id,
      action: "distribution.delete",
      entityType: "Distribution",
      entityId: id,
      summary: `Verteilung „${current.name}“ gelöscht`,
    });
  });
  publishChange({ scope: "distributions", userId: user.id });
  return { ok: true };
}
