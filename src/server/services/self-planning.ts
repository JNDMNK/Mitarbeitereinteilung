import "server-only";
import { z } from "zod";
import { addDays, todayIso } from "@/lib/dates";
import { assignmentCreateSchema, assignmentDeleteSchema, assignmentUpdateSchema } from "@/lib/planning-schemas";
import type { SessionUser } from "../auth/session";
import { db } from "../db";
import { badRequest, forbidden } from "../errors";
import { createAssignment, deleteAssignment, updateAssignment } from "./planning";

/** so viele Tage ab heute darf der Mitarbeiter selbst anpassen (wie in „Meine Einteilung“ angezeigt) */
export const SELF_PLAN_DAYS = 7;

const id = z.string().min(1).max(64);
const minute = z.number().int().min(0).max(1440);
const note = z.string().trim().max(300).nullish();

export const selfPlanSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), date: z.string(), siteId: id, startMin: minute, endMin: minute, note }),
  z.object({ action: z.literal("update"), id, version: z.number().int().positive(), siteId: id, startMin: minute, endMin: minute, note }),
  z.object({ action: z.literal("delete"), id, version: z.number().int().positive() }),
]);

export function canSelfPlan(user: Pick<SessionUser, "role" | "selfPlanning" | "employeeId">): boolean {
  return user.role === "EMPLOYEE" && user.selfPlanning && !!user.employeeId;
}

function assertWindow(date: string) {
  const today = todayIso();
  if (date < today) throw forbidden("Vergangene Tage können nicht mehr geändert werden.");
  if (date > addDays(today, SELF_PLAN_DAYS - 1)) throw forbidden(`Selbst eintragen geht nur für die nächsten ${SELF_PLAN_DAYS} Tage.`);
}

async function assertMasterSite(siteId: string) {
  const site = await db.site.findUnique({ where: { id: siteId }, select: { active: true, adHoc: true, status: true } });
  if (!site || !site.active || site.adHoc) throw badRequest("Bitte eine aktive Baustelle aus der Liste wählen.");
  if (site.status === "DONE") throw badRequest("Diese Baustelle ist abgeschlossen.");
}

/** Einsatz laden und prüfen, ob er auf einem Fahrzeug liegt, auf dem der Mitarbeiter an dem Tag eingeteilt ist */
async function ownAssignment(employeeId: string, assignmentId: string) {
  const a = await db.siteAssignment.findUnique({
    where: { id: assignmentId },
    select: { fixed: true, siteId: true, vehicleDay: { select: { date: true, crew: { where: { employeeId }, select: { id: true } } } } },
  });
  if (!a) throw badRequest("Der Einsatz wurde inzwischen gelöscht. Die Ansicht wird aktualisiert.");
  if (a.vehicleDay.crew.length === 0) throw forbidden("Das ist nicht deine Einteilung.");
  assertWindow(a.vehicleDay.date);
  if (a.fixed) throw forbidden("📌 Fixtermin – bitte beim Einteiler melden, wenn sich daran etwas ändert.");
  return a;
}

/**
 * Mitarbeiter mit Freigabe trägt auf seinem Fahrzeug selbst Baustellen ein, ändert oder entfernt sie.
 * Die eigentliche Arbeit (Überschneidungen, Protokoll, Live-Aktualisierung, Push an Kollegen) macht die Planung.
 */
export async function selfPlan(user: SessionUser, input: z.infer<typeof selfPlanSchema>) {
  if (!canSelfPlan(user)) throw forbidden("Du darfst deine Einteilung nicht selbst ändern. Bitte an den Einteiler wenden.");
  const employeeId = user.employeeId!;

  if (input.action === "create") {
    assertWindow(input.date);
    const crew = await db.crewMember.findFirst({
      where: { employeeId, date: input.date },
      select: { vehicleDay: { select: { vehicleId: true, vehicle: { select: { kind: true } } } } },
    });
    if (!crew) throw badRequest("An diesem Tag bist du noch keinem Fahrzeug zugeteilt – das macht der Einteiler.");
    if (crew.vehicleDay.vehicle.kind === "ROOM") throw badRequest("In einem Raum (z. B. Werkstatt) werden keine Baustellen eingetragen.");
    await assertMasterSite(input.siteId);
    return createAssignment(
      user.id,
      assignmentCreateSchema.parse({ date: input.date, vehicleId: crew.vehicleDay.vehicleId, siteId: input.siteId, startMin: input.startMin, endMin: input.endMin, note: input.note }),
      { selfPlanned: true },
    );
  }

  const cur = await ownAssignment(employeeId, input.id);
  if (input.action === "update") {
    // nur Zeiten geändert: auch bei freien Einträgen des Einteilers erlaubt
    if (input.siteId !== cur.siteId) await assertMasterSite(input.siteId);
    return updateAssignment(
      user.id,
      assignmentUpdateSchema.parse({ id: input.id, version: input.version, siteId: input.siteId, startMin: input.startMin, endMin: input.endMin, note: input.note }),
      { selfPlanned: true },
    );
  }
  return deleteAssignment(user.id, assignmentDeleteSchema.parse({ id: input.id, version: input.version }));
}

/** Baustellen zur Auswahl (nur Stammdaten, aktiv, nicht abgeschlossen) */
export function selectableSites() {
  return db.site.findMany({
    where: { active: true, adHoc: false, status: { not: "DONE" } },
    select: { id: true, name: true, address: true, customer: true, orderNumber: true },
    orderBy: { name: "asc" },
  });
}
