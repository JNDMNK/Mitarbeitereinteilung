import "server-only";
import type { z } from "zod";
import { SITE_STATUS_LABELS, type SiteStatus } from "@/lib/constants";
import type { siteCreateSchema, siteUpdateSchema } from "@/lib/masterdata-schemas";
import type { Role } from "@/lib/roles";
import { audit } from "../../audit";
import { publishChange } from "../../events";
import { db, type Tx } from "../../db";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { deactivation, describeChanges, summaryWith } from "./changes";

export function listSites() {
  return db.site.findMany({
    include: {
      manager: { select: { id: true, firstName: true, lastName: true, shortName: true, color: true } },
      files: { select: { id: true, name: true, mime: true, size: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: [{ active: "desc" }, { status: "asc" }, { name: "asc" }],
  });
}

/** Aktive Meister für die Auswahl an der Baustelle */
export function listManagers() {
  return db.employee.findMany({
    where: { active: true, qualification: "MEISTER" },
    select: { id: true, firstName: true, lastName: true, shortName: true, color: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

/** Meister prüfen; hat er eine Farbe, gilt sie für die Baustelle */
async function managerColor(tx: Tx, managerId: string | null | undefined): Promise<string | null> {
  if (!managerId) return null;
  const m = await tx.employee.findUnique({ where: { id: managerId }, select: { active: true, qualification: true, color: true } });
  if (!m || !m.active || m.qualification !== "MEISTER") throw badRequest("Bitte einen aktiven Meister wählen.");
  return m.color;
}

const fmtDate = (v: unknown) => (typeof v === "string" && v ? v.split("-").reverse().join(".") : "–");

export async function createSite(actorId: string, input: z.infer<typeof siteCreateSchema>) {
  const result = await db.$transaction(async (tx) => {
    const color = (await managerColor(tx, input.managerId)) ?? input.color;
    const s = await tx.site.create({ data: { ...input, color } });
    await audit(tx, { userId: actorId, action: "site.create", entityType: "Site", entityId: s.id, summary: `Baustelle "${s.name}" angelegt` });
    return s;
  });
  publishChange({ scope: "masterdata", userId: actorId });
  return result;
}

export async function updateSite(actorId: string, id: string, input: z.infer<typeof siteUpdateSchema>) {
  const { version, ...data } = input;
  const result = await db.$transaction(async (tx) => {
    const cur = await tx.site.findUnique({ where: { id } });
    if (!cur) throw notFound("Baustelle nicht gefunden.");
    const start = data.startDate === undefined ? cur.startDate : data.startDate;
    const end = data.endDate === undefined ? cur.endDate : data.endDate;
    if (start && end && start > end) throw badRequest("Das Ende darf nicht vor dem Beginn liegen.");
    // Baustelle mit Meister: immer in dessen Farbe
    const mColor = await managerColor(tx, data.managerId === undefined ? cur.managerId : data.managerId).catch((e) => {
      if (data.managerId === undefined) return null; // bisheriger Meister inzwischen inaktiv: nicht blockieren
      throw e;
    });
    if (mColor) data.color = mColor;
    const managers = data.managerId !== undefined && data.managerId !== cur.managerId
      ? await tx.employee.findMany({ where: { id: { in: [cur.managerId, data.managerId].filter(Boolean) as string[] } }, select: { id: true, firstName: true, lastName: true } })
      : [];

    const res = await tx.site.updateMany({ where: { id, version }, data: { ...data, ...deactivation(cur.active, data.active), version: { increment: 1 } } });
    if (res.count !== 1) throw conflict();
    const changes = describeChanges(
      cur,
      data,
      { name: "Name", address: "Adresse", customer: "Kunde", orderNumber: "Projekt-Nr.", startDate: "Beginn", endDate: "Ende", status: "Status", note: "Notiz", contactName: "Ansprechpartner", contactPhone: "Telefon vor Ort", accessNote: "Zugang", color: "Farbe", managerId: "Meister", active: "Aktiv", adHoc: "Freier Eintrag" },
      (key, v) =>
        key === "managerId"
          ? (() => {
              const m = managers.find((x) => x.id === v);
              return m ? `${m.firstName} ${m.lastName}` : "–";
            })()
          : key === "startDate" || key === "endDate"
          ? fmtDate(v)
          : key === "status"
            ? (SITE_STATUS_LABELS[v as SiteStatus] ?? String(v))
            : v === null || v === undefined || v === ""
              ? "–"
              : String(v),
    );
    await audit(tx, { userId: actorId, action: "site.update", entityType: "Site", entityId: id, summary: summaryWith(`Baustelle "${cur.name}" geändert`, changes) });
    return tx.site.findUniqueOrThrow({ where: { id } });
  });
  publishChange({ scope: "masterdata", userId: actorId });
  return result;
}

/**
 * Baustelle endgültig löschen (nur wenn deaktiviert) – inkl. aller Einsätze darauf.
 * Freie Einträge dürfen Einteiler und Admins löschen, feste Baustellen nur Admins.
 */
export async function deleteSite(actor: { id: string | null; role: Role }, id: string, version: number | null, reason?: string) {
  const result = await db.$transaction(async (tx) => {
    const s = await tx.site.findUnique({ where: { id } });
    if (!s) throw notFound("Baustelle nicht gefunden.");
    if (version !== null && s.version !== version) throw conflict();
    const label = s.adHoc ? `Freier Eintrag „${s.name}“` : `Baustelle „${s.name}“`;
    if (!s.adHoc && actor.role !== "ADMIN") throw forbidden("Feste Baustellen kann nur ein Admin endgültig löschen.");
    if (s.active) throw badRequest(`${label} ist noch aktiv. Bitte zuerst deaktivieren, dann löschen.`);
    const assignments = await tx.siteAssignment.findMany({ where: { siteId: id }, select: { vehicleDay: { select: { date: true } } } });
    await tx.siteAssignment.deleteMany({ where: { siteId: id } });
    await tx.site.delete({ where: { id } });
    await audit(tx, {
      userId: actor.id,
      action: "site.delete",
      entityType: "Site",
      entityId: id,
      summary: `${label} endgültig gelöscht${reason ? ` (${reason})` : ""} – ${assignments.length} Einsatz/Einsätze entfernt`,
    });
    return { label, count: assignments.length, dates: [...new Set(assignments.map((a) => a.vehicleDay.date))] };
  });
  publishChange({ scope: "masterdata", userId: actor.id ?? "system" });
  if (result.dates.length) publishChange({ scope: "planning", dates: result.dates, userId: actor.id ?? "system" });
  return { message: `${result.label} wurde endgültig gelöscht (${result.count} Einsatz/Einsätze entfernt).` };
}
