import "server-only";
import type { z } from "zod";
import { isAvailableOn, isoWeekday, OUTAGE_ICON, outageLabel, WEEKDAY_OPTIONS, worksOn } from "@/lib/constants";
import { addDays, diffDays, formatDayShort, formatRange, weekdayShort } from "@/lib/dates";
import { DUE_WARN_DAYS } from "@/lib/distributions";
import { isDayOff, isFirstWorkdayOfWeek, remainingWorkdaysOfWeek } from "@/lib/holidays";
import { absenceOn, findOverlap, siteWarnings, timeRange } from "@/lib/planning-logic";
import type {
  assignmentCreateSchema,
  assignmentDeleteSchema,
  assignmentUpdateSchema,
  crewAssignSchema,
  crewRemoveSchema,
  crewTransferSchema,
  dayCopySchema,
  vehicleReleaseSchema,
  vehicleTransferSchema,
  NewSite,
} from "@/lib/planning-schemas";
import type { PlanningData, PlanningResult } from "@/lib/planning-types";
import { userInitials } from "@/lib/initials";
import { formatMinutes } from "@/lib/time";
import { audit } from "../audit";
import { db, type Tx } from "../db";
import { ApiError, badRequest, conflict, notFound } from "../errors";
import { publishChange } from "../events";

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

export async function getPlanningData(from: string, to: string): Promise<PlanningData> {
  const [vehicleDays, absences, departments, absenceTypes, settings, outages] = await Promise.all([
    db.vehicleDay.findMany({
      where: { date: { gte: from, lte: to } },
      select: {
        id: true,
        date: true,
        vehicleId: true,
        note: true,
        version: true,
        crew: {
          select: { id: true, employeeId: true, sortOrder: true, assignedById: true, createdAt: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        assignments: {
          select: { id: true, siteId: true, startMin: true, endMin: true, note: true, fixed: true, fixedTimeMin: true, fixedNote: true, version: true, updatedById: true, updatedAt: true, selfPlanned: true },
          orderBy: { startMin: "asc" },
        },
      },
    }),
    db.absence.findMany({
      where: { startDate: { lte: to }, endDate: { gte: from } },
      select: { id: true, employeeId: true, typeId: true, startDate: true, endDate: true, note: true, withVehicle: true },
    }),
    db.department.findMany({ select: { id: true, name: true, color: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.absenceType.findMany({ select: { id: true, name: true, code: true, color: true }, orderBy: { sortOrder: "asc" } }),
    db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } }),
    db.vehicleOutage.findMany({
      where: { startDate: { lte: to }, endDate: { gte: from } },
      select: { id: true, vehicleId: true, startDate: true, endDate: true, reason: true, note: true, version: true },
    }),
  ]);

  const usedEmployees = new Set(vehicleDays.flatMap((v) => v.crew.map((c) => c.employeeId)));
  const usedVehicles = new Set(vehicleDays.map((v) => v.vehicleId));
  const usedSites = new Set(vehicleDays.flatMap((v) => v.assignments.map((a) => a.siteId)));
  const plannerIds = new Set(
    vehicleDays.flatMap((v) => [...v.crew.map((c) => c.assignedById), ...v.assignments.map((a) => a.updatedById)]).filter((x): x is string => !!x),
  );

  const [employees, vehicles, sites, planners, managers] = await Promise.all([
    db.employee.findMany({
      // nicht einteilbare (z. B. Meister in der Bauleitung) gehören nicht in die Planung
      where: { OR: [{ active: true, assignable: true }, { id: { in: [...usedEmployees] } }] },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        shortName: true,
        qualification: true,
        departmentId: true,
        phone: true,
        active: true,
        availableFrom: true,
        availableUntil: true,
        workDays: true,
        skills: true,
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.vehicle.findMany({
      where: { OR: [{ active: true }, { id: { in: [...usedVehicles] } }] },
      select: {
        id: true,
        kind: true,
        licensePlate: true,
        name: true,
        type: true,
        seats: true,
        active: true,
        sortOrder: true,
        defaultDriverId: true,
        departmentId: true,
        tuevDue: true,
        serviceDue: true,
        requiredLicense: true,
        showDistributions: true,
        defaultMembers: { select: { employeeId: true }, orderBy: { sortOrder: "asc" } },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    db.site.findMany({
      where: { OR: [{ active: true, status: { not: "DONE" } }, { id: { in: [...usedSites] } }] },
      select: { id: true, name: true, address: true, customer: true, orderNumber: true, startDate: true, endDate: true, status: true, note: true, color: true, managerId: true, active: true, adHoc: true, version: true },
      orderBy: { name: "asc" },
    }),
    db.user.findMany({
      where: { id: { in: [...plannerIds] } },
      select: { id: true, username: true, initials: true, employee: { select: { firstName: true, lastName: true, shortName: true } } },
    }),
    // Meister für die Zuordnung an Baustellen (auch nicht einteilbare)
    db.employee.findMany({
      where: { qualification: "MEISTER", active: true },
      select: { id: true, firstName: true, lastName: true, shortName: true, color: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
  ]);

  // Verteilerbau: für alle sichtbar, aber nur wenn ein aktiver Raum sie anzeigt
  const distributions = vehicles.some((v) => v.kind === "ROOM" && v.showDistributions)
    ? await db.distribution.findMany({
        where: {
          OR: [
            { startDate: { not: null, lte: to }, OR: [{ endDate: { gte: from } }, { endDate: null, status: { not: "DONE" } }] },
            { startDate: null, endDate: { gte: from, lte: to } },
            // inkl. Vorwarnung: Fixtermin bis zu DUE_WARN_DAYS Tage nach dem Bereich
            { dueDate: { gte: from, lte: addDays(to, DUE_WARN_DAYS) } },
          ],
        },
        select: { id: true, name: true, orderNumber: true, startDate: true, endDate: true, dueDate: true, status: true },
        orderBy: [{ dueDate: "asc" }, { startDate: "asc" }, { name: "asc" }],
      })
    : [];

  return {
    from,
    to,
    employees,
    vehicles: vehicles.map(({ defaultDriverId, defaultMembers, ...v }) => ({
      ...v,
      ownerId: defaultDriverId,
      defaultIds: [...(defaultDriverId ? [defaultDriverId] : []), ...defaultMembers.map((m) => m.employeeId)],
    })),
    sites,
    departments,
    absenceTypes,
    absences,
    outages,
    vehicleDays: vehicleDays.map((v) => ({
      ...v,
      crew: v.crew.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
      assignments: v.assignments.map((a) => ({ ...a, updatedAt: a.updatedAt.toISOString() })),
    })),
    planners: planners.map((u) => ({
      id: u.id,
      initials: userInitials(u),
      name: u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : u.username,
    })),
    distributions,
    managers: managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, shortName: m.shortName, color: m.color })),
    settings: { defaultStartMin: settings.defaultStartMin, defaultEndMin: settings.defaultEndMin },
  };
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

const fixedTimeText = (min: number | null | undefined) => (min === null || min === undefined ? "" : ` ${formatMinutes(min)} Uhr`);
const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
const periodText = (e: { availableFrom: string | null; availableUntil: string | null }) =>
  e.availableFrom && e.availableUntil
    ? formatRange(e.availableFrom, e.availableUntil)
    : e.availableUntil
      ? `bis ${formatRange(e.availableUntil, e.availableUntil)}`
      : `ab ${formatRange(e.availableFrom!, e.availableFrom!)}`;

async function loadVehicle(tx: Tx, vehicleId: string) {
  const v = await tx.vehicle.findUnique({
    where: { id: vehicleId },
    include: { defaultMembers: { orderBy: { sortOrder: "asc" } } },
  });
  if (!v) throw notFound("Fahrzeug nicht gefunden.");
  return v;
}

async function loadEmployee(tx: Tx, employeeId: string) {
  const e = await tx.employee.findUnique({ where: { id: employeeId } });
  if (!e) throw notFound("Mitarbeiter nicht gefunden.");
  return e;
}

async function absentOn(tx: Tx, employeeId: string, date: string) {
  return tx.absence.findFirst({ where: { employeeId, startDate: { lte: date }, endDate: { gte: date } }, include: { type: true } });
}

/**
 * Ist das Fahrzeug an dem Tag weg? (Ausfall wie Werkstatt/TÜV oder Besitzer mit Fahrzeug abwesend)
 * Liefert `text` (ganzer Satz-Teil) und `short` (Kurzform) – oder null.
 */
async function vehicleBlock(tx: Tx, vehicle: { id: string; defaultDriverId: string | null }, date: string): Promise<{ text: string; short: string } | null> {
  const outage = await tx.vehicleOutage.findFirst({ where: { vehicleId: vehicle.id, startDate: { lte: date }, endDate: { gte: date } } });
  if (outage) {
    const label = outageLabel(outage.reason);
    return { text: `${OUTAGE_ICON} ${label} bis ${formatDayShort(outage.endDate)}${outage.note ? ` (${outage.note})` : ""}`, short: label };
  }
  if (!vehicle.defaultDriverId) return null;
  const abs = await tx.absence.findFirst({
    where: { employeeId: vehicle.defaultDriverId, withVehicle: true, startDate: { lte: date }, endDate: { gte: date } },
    include: { type: true, employee: true },
  });
  return abs ? { text: `mit ${fullName(abs.employee)} abwesend (${abs.type.name})`, short: `mit ${abs.employee.shortName} abwesend` } : null;
}

function assertNotRoom(vehicle: { kind: string; name: string }) {
  if (vehicle.kind === "ROOM") throw badRequest(`„${vehicle.name}“ ist ein Raum und kann nicht auf eine Baustelle eingeplant werden.`);
}

async function assertVehicleAvailable(tx: Tx, vehicle: { id: string; licensePlate: string; defaultDriverId: string | null }, date: string) {
  const block = await vehicleBlock(tx, vehicle, date);
  if (block) throw badRequest(`${vehicle.licensePlate} ist am ${formatDayShort(date)} nicht verfügbar – ${block.text}.`);
}

/**
 * Fahrzeug-Tag holen oder anlegen. Beim Anlegen wird die Standard-Besatzung
 * vorbelegt – außer abwesende, inaktive oder anderweitig eingeteilte Mitarbeiter.
 */
async function ensureVehicleDay(tx: Tx, actorId: string, date: string, vehicleId: string, messages: string[], prefill = true) {
  const existing = await tx.vehicleDay.findUnique({ where: { date_vehicleId: { date, vehicleId } } });
  if (existing) return existing;

  const vehicle = await loadVehicle(tx, vehicleId);
  if (!vehicle.active) throw badRequest(`Fahrzeug ${vehicle.licensePlate} ist deaktiviert.`);
  await assertVehicleAvailable(tx, vehicle, date);
  const vd = await tx.vehicleDay.create({ data: { date, vehicleId } });
  if (!prefill) return vd;

  const defaults = [...(vehicle.defaultDriverId ? [vehicle.defaultDriverId] : []), ...vehicle.defaultMembers.map((m) => m.employeeId)];
  if (defaults.length === 0) return vd;

  const [emps, taken, absences] = await Promise.all([
    tx.employee.findMany({ where: { id: { in: defaults } } }),
    tx.crewMember.findMany({ where: { date, employeeId: { in: defaults } }, include: { vehicleDay: { include: { vehicle: true } } } }),
    tx.absence.findMany({ where: { employeeId: { in: defaults }, startDate: { lte: date }, endDate: { gte: date } }, include: { type: true } }),
  ]);
  const added: string[] = [];
  const skipped: string[] = [];
  for (const empId of defaults) {
    const e = emps.find((x) => x.id === empId);
    if (!e) continue;
    const abs = absences.find((a) => a.employeeId === empId);
    const busy = taken.find((t) => t.employeeId === empId);
    if (!e.active) skipped.push(`${e.shortName} (inaktiv)`);
    else if (!e.assignable) skipped.push(`${e.shortName} (nicht einteilbar)`);
    else if (!isAvailableOn(e, date)) skipped.push(`${e.shortName} (nicht im Betrieb)`);
    else if (!worksOn(e, date)) skipped.push(`${e.shortName} (arbeitsfrei)`);
    else if (abs) skipped.push(`${e.shortName} (${abs.type.name})`);
    else if (busy) skipped.push(`${e.shortName} (schon auf ${busy.vehicleDay.vehicle.licensePlate})`);
    else if (added.length >= vehicle.seats) skipped.push(`${e.shortName} (kein Sitzplatz frei)`);
    else {
      await tx.crewMember.create({ data: { vehicleDayId: vd.id, date, employeeId: empId, sortOrder: added.length, assignedById: actorId } });
      added.push(e.shortName);
    }
  }
  if (added.length) messages.push(`Standard-Besatzung von ${vehicle.licensePlate} vorbelegt: ${added.join(", ")}.`);
  if (skipped.length) messages.push(`Nicht vorbelegt: ${skipped.join(", ")}.`);
  if (added.length) await fillWeekFromDay(tx, actorId, date, messages, [vehicleId]);
  return vd;
}

/** Leeren Fahrzeug-Tag (keine Besatzung, kein Einsatz) entfernen */
async function cleanupVehicleDay(tx: Tx, vehicleDayId: string) {
  const vd = await tx.vehicleDay.findUnique({ where: { id: vehicleDayId }, include: { _count: { select: { crew: true, assignments: true } } } });
  if (vd && vd._count.crew === 0 && vd._count.assignments === 0) await tx.vehicleDay.delete({ where: { id: vehicleDayId } });
}

async function bumpVehicleDay(tx: Tx, vehicleDayId: string) {
  await tx.vehicleDay.update({ where: { id: vehicleDayId }, data: { version: { increment: 1 } } });
}

function finish(userId: string, dates: string[], messages: string[], warnings: string[]): PlanningResult {
  // Wochen-Kolonnen können die restlichen Tage der Woche mit ändern
  const all = dates.flatMap((d) => (isFirstWorkdayOfWeek(d) ? [d, ...remainingWorkdaysOfWeek(d)] : [d]));
  publishChange({ scope: "planning", dates: [...new Set(all)], userId });
  return { ok: true, messages, warnings };
}

// ---------------------------------------------------------------------------
// Besatzung
// ---------------------------------------------------------------------------

/**
 * Mitarbeiter an einem Tag auf ein Fahrzeug setzen (verschiebt ihn, falls er
 * schon auf einem anderen sitzt). `expectedFrom` = wo der Client ihn vermutet.
 */
async function assignCrewTx(
  tx: Tx,
  actorId: string,
  p: { date: string; employeeId: string; vehicleId: string; expectedFrom: string | null },
  messages: string[],
  warnings: string[],
  week = true,
) {
  const emp = await loadEmployee(tx, p.employeeId);
  if (!emp.active) throw badRequest(`${fullName(emp)} ist deaktiviert.`);
  if (!emp.assignable) throw badRequest(`${fullName(emp)} ist für die Einteilung deaktiviert (Stammdaten → Mitarbeiter).`);
  const vehicle = await loadVehicle(tx, p.vehicleId);

  const current = await tx.crewMember.findUnique({
    where: { date_employeeId: { date: p.date, employeeId: p.employeeId } },
    include: { vehicleDay: { include: { vehicle: true } } },
  });
  const currentVehicleId = current?.vehicleDay.vehicleId ?? null;
  if (currentVehicleId !== p.expectedFrom) {
    throw conflict(
      current
        ? `${fullName(emp)} wurde am ${formatDayShort(p.date)} inzwischen auf ${current.vehicleDay.vehicle.licensePlate} eingeteilt. Die Ansicht wird aktualisiert.`
        : `${fullName(emp)} ist am ${formatDayShort(p.date)} inzwischen nicht mehr eingeteilt. Die Ansicht wird aktualisiert.`,
    );
  }
  if (currentVehicleId === p.vehicleId) return;
  await assertVehicleAvailable(tx, vehicle, p.date);

  // Arbeitsfreier Tag: manuelles Einteilen als Ausnahme erlaubt (Notfall, Restarbeiten) – nur mit Hinweis
  if (!worksOn(emp, p.date)) {
    warnings.push(`${fullName(emp)} hat ${WEEKDAY_OPTIONS[isoWeekday(p.date) - 1].long} normalerweise frei – als Ausnahme eingeteilt (${formatDayShort(p.date)}).`);
  }
  if (!isAvailableOn(emp, p.date)) {
    throw badRequest(`${fullName(emp)} ist am ${formatDayShort(p.date)} nicht im Betrieb (${periodText(emp)}).`);
  }

  // Abwesende können nicht eingeteilt werden (nur zurück in den Pool)
  const absence = await absentOn(tx, emp.id, p.date);
  if (absence) {
    throw badRequest(
      `${fullName(emp)} ist am ${formatDayShort(p.date)} abwesend (${absence.type.name}) und kann nicht eingeteilt werden. Bitte zuerst die Abwesenheit ändern.`,
    );
  }

  if (current) {
    await tx.crewMember.delete({ where: { id: current.id } });
    await bumpVehicleDay(tx, current.vehicleDayId);
    await cleanupVehicleDay(tx, current.vehicleDayId);
  }
  // Einzelne Person auf ein Fahrzeug: keine Vorbelegung (die gibt es beim Einplanen des Fahrzeugs)
  const vd = await ensureVehicleDay(tx, actorId, p.date, p.vehicleId, messages, false);
  const already = await tx.crewMember.findUnique({ where: { date_employeeId: { date: p.date, employeeId: p.employeeId } } });
  if (!already) {
    const count = await tx.crewMember.count({ where: { vehicleDayId: vd.id } });
    await tx.crewMember.create({ data: { vehicleDayId: vd.id, date: p.date, employeeId: p.employeeId, sortOrder: count, assignedById: actorId } });
  }
  await bumpVehicleDay(tx, vd.id);

  const crewCount = await tx.crewMember.count({ where: { vehicleDayId: vd.id } });
  if (crewCount > vehicle.seats) warnings.push(`${vehicle.licensePlate} ist am ${formatDayShort(p.date)} überbelegt (${crewCount}/${vehicle.seats}).`);

  await audit(tx, {
    userId: actorId,
    action: current ? "crew.move" : "crew.assign",
    entityType: "CrewMember",
    entityId: emp.id,
    date: p.date,
    summary: current
      ? `${fullName(emp)} von ${current.vehicleDay.vehicle.licensePlate} nach ${vehicle.licensePlate} verschoben (${formatDayShort(p.date)})`
      : `${fullName(emp)} auf ${vehicle.licensePlate} eingeteilt (${formatDayShort(p.date)})`,
  });
  if (week) await syncWeek(tx, actorId, p.date, [{ employeeId: emp.id, fromVehicleId: currentVehicleId, toVehicleId: p.vehicleId }], messages);
}

async function removeCrewTx(tx: Tx, actorId: string, p: { date: string; employeeId: string; expectedFrom: string }, messages: string[] = [], week = true) {
  const emp = await loadEmployee(tx, p.employeeId);
  const current = await tx.crewMember.findUnique({
    where: { date_employeeId: { date: p.date, employeeId: p.employeeId } },
    include: { vehicleDay: { include: { vehicle: true } } },
  });
  if (!current || current.vehicleDay.vehicleId !== p.expectedFrom) {
    throw conflict(`${fullName(emp)} wurde am ${formatDayShort(p.date)} inzwischen umgeplant. Die Ansicht wird aktualisiert.`);
  }
  await tx.crewMember.delete({ where: { id: current.id } });
  await bumpVehicleDay(tx, current.vehicleDayId);
  await cleanupVehicleDay(tx, current.vehicleDayId);
  await audit(tx, {
    userId: actorId,
    action: "crew.remove",
    entityType: "CrewMember",
    entityId: emp.id,
    date: p.date,
    summary: `${fullName(emp)} von ${current.vehicleDay.vehicle.licensePlate} entfernt (${formatDayShort(p.date)})`,
  });
  if (week) await syncWeek(tx, actorId, p.date, [{ employeeId: emp.id, fromVehicleId: current.vehicleDay.vehicleId, toVehicleId: null }], messages);
}

// ---------------------------------------------------------------------------
// Wochen-Kolonnen: Einteilung am ersten Arbeitstag gilt für die restliche Woche
// ---------------------------------------------------------------------------

type WeekChange = { employeeId: string; fromVehicleId: string | null; toVehicleId: string | null };

async function weekCrewsEnabled(tx: Tx) {
  const s = await tx.appSettings.findUnique({ where: { id: 1 }, select: { weekCrews: true } });
  return s?.weekCrews ?? true;
}

/**
 * Änderungen vom ersten Arbeitstag der Woche auf die restlichen Arbeitstage übertragen.
 * - Neu eingeteilt: an freien Tagen auf dasselbe Fahrzeug (Abwesende, Praktikanten,
 *   anderweitig Eingeteilte und belegte Fahrzeuge werden ausgelassen).
 * - Verschoben/entfernt: nur dort mitziehen, wo die Person noch auf dem alten Fahrzeug sitzt.
 * Räume werden nicht übertragen. Manuelle Einteilungen an späteren Tagen bleiben unangetastet.
 */
async function syncWeek(tx: Tx, actorId: string, date: string, changes: WeekChange[], messages: string[]) {
  if (changes.length === 0 || !isFirstWorkdayOfWeek(date)) return;
  const days = remainingWorkdaysOfWeek(date);
  if (days.length === 0 || !(await weekCrewsEnabled(tx))) return;

  const vehicleIds = [...new Set(changes.flatMap((c) => [c.fromVehicleId, c.toVehicleId]).filter(Boolean) as string[])];
  const vehicles = new Map((await tx.vehicle.findMany({ where: { id: { in: vehicleIds } } })).map((v) => [v.id, v]));
  const isRoom = (id: string | null) => !!id && vehicles.get(id)?.kind === "ROOM";

  let added = 0;
  let moved = 0;
  let removed = 0;
  const skipped: string[] = [];
  const names: string[] = [];

  for (const c of changes) {
    const emp = await tx.employee.findUnique({ where: { id: c.employeeId } });
    if (!emp || emp.qualification === "PRAKTIKANT") continue;
    if (isRoom(c.toVehicleId)) continue; // Lager/Schulung gilt nur für den Tag
    const from = isRoom(c.fromVehicleId) ? null : c.fromVehicleId;
    const to = c.toVehicleId;
    if (!from && !to) continue;
    let touched = false;

    for (const d of days) {
      const current = await tx.crewMember.findUnique({ where: { date_employeeId: { date: d, employeeId: emp.id } }, include: { vehicleDay: true } });
      // Bereits eingeteilt: nur mitziehen, wenn die Person dort noch auf dem alten Fahrzeug sitzt
      if (current && (!from || current.vehicleDay.vehicleId !== from || current.vehicleDay.vehicleId === to)) continue;
      if (!current && !to) continue;

      const removeCurrent = async () => {
        if (!current) return;
        await tx.crewMember.delete({ where: { id: current.id } });
        await bumpVehicleDay(tx, current.vehicleDayId);
        await cleanupVehicleDay(tx, current.vehicleDayId);
      };
      if (!to) {
        await removeCurrent();
        removed++;
        touched = true;
        continue;
      }

      // Kann die Person an diesem Tag auf `to`? Sonst bleibt alles, wie es ist.
      const vehicle = vehicles.get(to)!;
      const label = `${emp.shortName} ${weekdayShort(d)}`;
      if (!emp.active || !vehicle.active) continue;
      if (!worksOn(emp, d)) {
        skipped.push(`${label} (arbeitsfrei)`);
        continue;
      }
      if (!isAvailableOn(emp, d)) {
        skipped.push(`${label} (nicht im Betrieb)`);
        continue;
      }
      const abs = await absentOn(tx, emp.id, d);
      if (abs) {
        skipped.push(`${label} (${abs.type.name})`);
        continue;
      }
      if (await vehicleBlock(tx, vehicle, d)) {
        skipped.push(`${label} (${vehicle.licensePlate} nicht verfügbar)`);
        continue;
      }
      const existingVd = await tx.vehicleDay.findUnique({ where: { date_vehicleId: { date: d, vehicleId: to } } });
      const seatsTaken = existingVd ? await tx.crewMember.count({ where: { vehicleDayId: existingVd.id } }) : 0;
      if (seatsTaken >= vehicle.seats) {
        skipped.push(`${label} (${vehicle.licensePlate} voll)`);
        continue;
      }
      await removeCurrent();
      const vd = existingVd ?? (await ensureVehicleDay(tx, actorId, d, to, [], false));
      await tx.crewMember.create({ data: { vehicleDayId: vd.id, date: d, employeeId: emp.id, sortOrder: seatsTaken, assignedById: actorId } });
      await bumpVehicleDay(tx, vd.id);
      if (current) moved++;
      else added++;
      touched = true;
    }
    if (touched) names.push(emp.shortName);
  }

  const total = added + moved + removed;
  if (total > 0) {
    const range = `${weekdayShort(days[0])}–${weekdayShort(days[days.length - 1])}`;
    const parts = [added && `${added} eingeteilt`, moved && `${moved} umgesetzt`, removed && `${removed} entfernt`].filter(Boolean).join(", ");
    messages.push(`Wochen-Kolonne übernommen (${range}): ${parts}.`);
    await audit(tx, {
      userId: actorId,
      action: "crew.week",
      entityType: "CrewMember",
      entityId: date,
      date,
      summary: `Wochen-Kolonne ab ${formatDayShort(date)} auf ${range} übertragen (${parts}): ${names.join(", ")}`,
    });
  }
  if (skipped.length) messages.push(`Für die Woche nicht übernommen: ${skipped.join(", ")}.`);
}

/** Gesamte Besatzung (optional nur bestimmter Fahrzeuge) eines ersten Arbeitstags in die Woche übernehmen */
async function fillWeekFromDay(tx: Tx, actorId: string, date: string, messages: string[], vehicleIds?: string[]) {
  if (!isFirstWorkdayOfWeek(date)) return;
  const crew = await tx.crewMember.findMany({
    where: { date, ...(vehicleIds ? { vehicleDay: { vehicleId: { in: vehicleIds } } } : {}) },
    include: { vehicleDay: true },
    orderBy: { sortOrder: "asc" },
  });
  await syncWeek(tx, actorId, date, crew.map((c) => ({ employeeId: c.employeeId, fromVehicleId: null, toVehicleId: c.vehicleDay.vehicleId })), messages);
}

export async function assignCrew(actorId: string, input: z.infer<typeof crewAssignSchema>): Promise<PlanningResult> {
  const messages: string[] = [];
  const warnings: string[] = [];
  await db.$transaction((tx) =>
    assignCrewTx(tx, actorId, { date: input.date, employeeId: input.employeeId, vehicleId: input.vehicleId, expectedFrom: input.expectedFromVehicleId }, messages, warnings),
  );
  return finish(actorId, [input.date], messages, warnings);
}

export async function removeCrew(actorId: string, input: z.infer<typeof crewRemoveSchema>): Promise<PlanningResult> {
  const messages: string[] = [];
  await db.$transaction((tx) => removeCrewTx(tx, actorId, { date: input.date, employeeId: input.employeeId, expectedFrom: input.expectedFromVehicleId }, messages));
  return finish(actorId, [input.date], messages, []);
}

/** Mitarbeiter auf ein Fahrzeug an einem anderen Tag verschieben oder kopieren */
export async function transferCrew(actorId: string, input: z.infer<typeof crewTransferSchema>): Promise<PlanningResult> {
  const messages: string[] = [];
  const warnings: string[] = [];
  await db.$transaction(async (tx) => {
    await assignCrewTx(
      tx,
      actorId,
      { date: input.toDate, employeeId: input.employeeId, vehicleId: input.toVehicleId, expectedFrom: input.toExpectedVehicleId },
      messages,
      warnings,
    );
    if (!input.copy && input.fromVehicleId && input.fromDate !== input.toDate) {
      await removeCrewTx(tx, actorId, { date: input.fromDate, employeeId: input.employeeId, expectedFrom: input.fromVehicleId }, messages);
    }
  });
  return finish(actorId, [input.fromDate, input.toDate], messages, warnings);
}

// ---------------------------------------------------------------------------
// Baustelleneinsätze
// ---------------------------------------------------------------------------

const ADHOC_COLORS = ["#0d9488", "#2563eb", "#7c3aed", "#c026d3", "#ea580c", "#65a30d", "#0891b2", "#db2777"];

/** Bestehende Baustelle laden oder freie Baustelle anlegen */
async function resolveSite(tx: Tx, actorId: string, siteId: string | undefined, newSite: NewSite | undefined, date: string) {
  if (newSite) {
    // gleichnamigen, aktiven freien Eintrag wiederverwenden (z. B. am Folgetag erneut eingegeben)
    const existing = await tx.site.findFirst({ where: { adHoc: true, active: true, name: newSite.name, address: newSite.address, orderNumber: newSite.orderNumber ?? null } });
    if (existing) return existing;
    let h = 0;
    for (const ch of newSite.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const site = await tx.site.create({
      data: { name: newSite.name, address: newSite.address, orderNumber: newSite.orderNumber ?? null, startDate: newSite.startDate ?? null, endDate: newSite.endDate ?? null, status: "ACTIVE", adHoc: true, color: ADHOC_COLORS[h % ADHOC_COLORS.length] },
    });
    await audit(tx, {
      userId: actorId,
      action: "site.create",
      entityType: "Site",
      entityId: site.id,
      date,
      summary: `Freie Baustelle „${site.name}“${site.orderNumber ? ` (Projekt-Nr. ${site.orderNumber})` : ""} in der Planung angelegt`,
    });
    return site;
  }
  const site = siteId ? await tx.site.findUnique({ where: { id: siteId } }) : null;
  if (!site) throw badRequest("Bitte eine Baustelle wählen.");
  return site;
}

async function assertNoOverlap(tx: Tx, vehicleDayId: string, start: number, end: number, exceptId?: string) {
  const others = await tx.siteAssignment.findMany({
    where: { vehicleDayId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    include: { site: true },
  });
  const clash = findOverlap(others, start, end);
  if (clash) {
    throw new ApiError(409, `Überschneidet sich mit dem Einsatz ${timeRange(clash.startMin, clash.endMin)} auf „${clash.site.name}“.`, "overlap");
  }
}

const MAX_RANGE_DAYS = 62;

/**
 * Einsatz (Fahrzeug auf Baustelle, gleiche Zeit) an den Folgetagen bis `untilDate` wiederholen.
 * Besatzung: hat das Fahrzeug am Folgetag noch keine, wird die des Ausgangstags übernommen
 * (Abwesende/anderweitig Eingeteilte ausgelassen). Feste Termine werden nicht übertragen.
 */
async function repeatAssignment(
  tx: Tx,
  actorId: string,
  p: { fromDate: string; untilDate: string; includeDaysOff: boolean; vehicleId: string; siteId: string; startMin: number; endMin: number; note: string | null },
  messages: string[],
  warnings: string[],
): Promise<string[]> {
  if (p.untilDate <= p.fromDate) return [];
  if (diffDays(p.fromDate, p.untilDate) > MAX_RANGE_DAYS) throw badRequest(`Der Zeitraum darf höchstens ${MAX_RANGE_DAYS} Tage lang sein.`);
  const vehicle = await loadVehicle(tx, p.vehicleId);
  const site = await tx.site.findUniqueOrThrow({ where: { id: p.siteId } });
  const srcCrew = await tx.crewMember.findMany({
    where: { date: p.fromDate, vehicleDay: { vehicleId: p.vehicleId } },
    include: { employee: true },
    orderBy: { sortOrder: "asc" },
  });
  const done: string[] = [];
  const skipped: string[] = [];
  const crewSkipped = { absent: [] as string[], busy: [] as string[] };
  for (let d = addDays(p.fromDate, 1); d <= p.untilDate; d = addDays(d, 1)) {
    if (!p.includeDaysOff && isDayOff(d)) continue;
    const block = await vehicleBlock(tx, vehicle, d);
    if (block) {
      skipped.push(`${formatDayShort(d)} (${block.short})`);
      continue;
    }
    const existing = await tx.vehicleDay.findUnique({ where: { date_vehicleId: { date: d, vehicleId: p.vehicleId } }, include: { assignments: true, _count: { select: { crew: true } } } });
    const clash = existing ? findOverlap(existing.assignments, p.startMin, p.endMin) : undefined;
    if (clash) {
      skipped.push(`${formatDayShort(d)} (Zeit belegt)`);
      continue;
    }
    const vd = existing ?? (await tx.vehicleDay.create({ data: { date: d, vehicleId: p.vehicleId } }));
    if (!existing || existing._count.crew === 0) await copyCrewInto(tx, actorId, vd.id, d, srcCrew, crewSkipped);
    await tx.siteAssignment.create({ data: { vehicleDayId: vd.id, siteId: p.siteId, startMin: p.startMin, endMin: p.endMin, note: p.note, updatedById: actorId } });
    await bumpVehicleDay(tx, vd.id);
    done.push(d);
    for (const w of siteWarnings(site, d)) warnings.push(`${formatDayShort(d)}: ${w.text}`);
  }
  if (done.length) {
    messages.push(`Auch eingeplant: ${done.map((d) => weekdayShort(d) + " " + d.slice(8, 10) + "." + d.slice(5, 7) + ".").join(", ")}`);
    await audit(tx, {
      userId: actorId,
      action: "assignment.create",
      entityType: "SiteAssignment",
      entityId: p.siteId,
      date: p.fromDate,
      summary: `${vehicle.licensePlate} auf „${site.name}“ über mehrere Tage eingeplant (${timeRange(p.startMin, p.endMin)}): ${done.map(formatDayShort).join(", ")}`,
    });
  }
  if (skipped.length) warnings.push(`Nicht eingeplant: ${skipped.join(", ")}.`);
  warnings.push(...skippedWarnings(crewSkipped));
  return done;
}

/** opts.selfPlanned: vom Mitarbeiter selbst eingetragen (Markierung für den Einteiler) */
export async function createAssignment(actorId: string, input: z.infer<typeof assignmentCreateSchema>, opts: { selfPlanned?: boolean } = {}): Promise<PlanningResult> {
  const messages: string[] = [];
  const warnings: string[] = [];
  let extraDates: string[] = [];
  await db.$transaction(async (tx) => {
    const site = await resolveSite(tx, actorId, input.siteId, input.newSite, input.date);
    if (!site.active) throw badRequest("Bitte eine aktive Baustelle wählen.");
    const vehicle = await loadVehicle(tx, input.vehicleId);
    assertNotRoom(vehicle);
    await assertVehicleAvailable(tx, vehicle, input.date);
    const vd = await ensureVehicleDay(tx, actorId, input.date, input.vehicleId, messages);
    await assertNoOverlap(tx, vd.id, input.startMin, input.endMin);
    await tx.siteAssignment.create({
      data: {
        vehicleDayId: vd.id,
        siteId: site.id,
        startMin: input.startMin,
        endMin: input.endMin,
        note: input.note || null,
        fixed: !!input.fixed,
        fixedTimeMin: input.fixed ? (input.fixedTimeMin ?? null) : null,
        fixedNote: input.fixed ? input.fixedNote || null : null,
        updatedById: actorId,
        selfPlanned: !!opts.selfPlanned,
      },
    });
    await bumpVehicleDay(tx, vd.id);
    warnings.push(...siteWarnings(site, input.date).map((w) => w.text));
    await audit(tx, {
      userId: actorId,
      action: "assignment.create",
      entityType: "SiteAssignment",
      entityId: vd.id,
      date: input.date,
      summary: `${vehicle.licensePlate} auf „${site.name}“ eingeplant, ${timeRange(input.startMin, input.endMin)} (${formatDayShort(input.date)})${input.fixed ? ` – 📌 fester Termin${fixedTimeText(input.fixedTimeMin)}` : ""}`,
    });
    if (input.untilDate) {
      extraDates = await repeatAssignment(
        tx,
        actorId,
        { fromDate: input.date, untilDate: input.untilDate, includeDaysOff: !!input.includeDaysOff, vehicleId: vehicle.id, siteId: site.id, startMin: input.startMin, endMin: input.endMin, note: input.note || null },
        messages,
        warnings,
      );
    }
  });
  return finish(actorId, [input.date, ...extraDates], messages, warnings);
}

/** Änderung durch den Einteiler hebt die Markierung „selbst eingetragen“ auf */
export async function updateAssignment(actorId: string, input: z.infer<typeof assignmentUpdateSchema>, opts: { selfPlanned?: boolean } = {}): Promise<PlanningResult> {
  const warnings: string[] = [];
  const messages: string[] = [];
  let extraDates: string[] = [];
  let date = "";
  await db.$transaction(async (tx) => {
    const cur = await tx.siteAssignment.findUnique({ where: { id: input.id }, include: { site: true, vehicleDay: { include: { vehicle: true } } } });
    if (!cur) throw conflict("Der Einsatz wurde inzwischen gelöscht. Die Ansicht wird aktualisiert.");
    date = cur.vehicleDay.date;
    const start = input.startMin ?? cur.startMin;
    const end = input.endMin ?? cur.endMin;
    if (end <= start) throw badRequest("Das Ende muss nach dem Beginn liegen.");
    const site = input.newSite
      ? await resolveSite(tx, actorId, undefined, input.newSite, date)
      : input.siteId && input.siteId !== cur.siteId
        ? await tx.site.findUnique({ where: { id: input.siteId } })
        : cur.site;
    if (!site || (!site.active && site.id !== cur.siteId)) throw badRequest("Bitte eine aktive Baustelle wählen.");
    await assertNoOverlap(tx, cur.vehicleDayId, start, end, cur.id);

    const res = await tx.siteAssignment.updateMany({
      where: { id: cur.id, version: input.version },
      data: {
        siteId: site.id,
        startMin: start,
        endMin: end,
        ...(input.note !== undefined ? { note: input.note || null } : {}),
        ...(input.fixed !== undefined
          ? { fixed: input.fixed, fixedTimeMin: input.fixed ? (input.fixedTimeMin ?? null) : null, fixedNote: input.fixed ? input.fixedNote || null : null }
          : {}),
        updatedById: actorId,
        selfPlanned: !!opts.selfPlanned,
        version: { increment: 1 },
      },
    });
    if (res.count !== 1) throw conflict();
    await bumpVehicleDay(tx, cur.vehicleDayId);
    if (site.id !== cur.siteId) warnings.push(...siteWarnings(site, date).map((w) => w.text));

    const changes: string[] = [];
    if (site.id !== cur.siteId) changes.push(`Baustelle „${cur.site.name}“ → „${site.name}“`);
    if (start !== cur.startMin || end !== cur.endMin) changes.push(`Zeit ${timeRange(cur.startMin, cur.endMin)} → ${timeRange(start, end)}`);
    if (input.note !== undefined && (input.note || null) !== cur.note) changes.push("Notiz geändert");
    if (input.fixed !== undefined) {
      const newTime = input.fixed ? (input.fixedTimeMin ?? null) : null;
      if (input.fixed !== cur.fixed) changes.push(input.fixed ? `📌 fester Termin${fixedTimeText(newTime)}` : "fester Termin aufgehoben");
      else if (input.fixed && newTime !== cur.fixedTimeMin) changes.push(`Terminuhrzeit${fixedTimeText(cur.fixedTimeMin)} →${fixedTimeText(newTime) || " –"}`);
    }
    await audit(tx, {
      userId: actorId,
      action: "assignment.update",
      entityType: "SiteAssignment",
      entityId: cur.id,
      date,
      summary: `Einsatz ${cur.vehicleDay.vehicle.licensePlate} (${formatDayShort(date)}) geändert${changes.length ? ": " + changes.join(", ") : ""}`,
    });
    if (input.untilDate) {
      extraDates = await repeatAssignment(
        tx,
        actorId,
        { fromDate: date, untilDate: input.untilDate, includeDaysOff: !!input.includeDaysOff, vehicleId: cur.vehicleDay.vehicleId, siteId: site.id, startMin: start, endMin: end, note: input.note !== undefined ? input.note || null : cur.note },
        messages,
        warnings,
      );
    }
  });
  return finish(actorId, [date, ...extraDates], messages, warnings);
}

export async function deleteAssignment(actorId: string, input: z.infer<typeof assignmentDeleteSchema>): Promise<PlanningResult> {
  let date = "";
  await db.$transaction(async (tx) => {
    const cur = await tx.siteAssignment.findUnique({ where: { id: input.id }, include: { site: true, vehicleDay: { include: { vehicle: true } } } });
    if (!cur) throw conflict("Der Einsatz wurde inzwischen gelöscht. Die Ansicht wird aktualisiert.");
    date = cur.vehicleDay.date;
    const res = await tx.siteAssignment.deleteMany({ where: { id: cur.id, version: input.version } });
    if (res.count !== 1) throw conflict();
    await bumpVehicleDay(tx, cur.vehicleDayId);
    await cleanupVehicleDay(tx, cur.vehicleDayId);
    await audit(tx, {
      userId: actorId,
      action: "assignment.delete",
      entityType: "SiteAssignment",
      entityId: cur.id,
      date,
      summary: `${cur.vehicleDay.vehicle.licensePlate} von „${cur.site.name}“ entfernt, ${timeRange(cur.startMin, cur.endMin)} (${formatDayShort(date)})`,
    });
  });
  return finish(actorId, [date], [], []);
}

/** Fahrzeug für den Tag komplett freigeben: Besatzung zurück in den Pool, Einsätze löschen */
export async function releaseVehicle(actorId: string, input: z.infer<typeof vehicleReleaseSchema>): Promise<PlanningResult> {
  const releaseMessages: string[] = [];
  await db.$transaction(async (tx) => {
    const vd = await tx.vehicleDay.findUnique({
      where: { date_vehicleId: { date: input.date, vehicleId: input.vehicleId } },
      include: { vehicle: true, _count: { select: { crew: true, assignments: true } } },
    });
    if (!vd) return;
    const crewBefore = await tx.crewMember.findMany({ where: { vehicleDayId: vd.id }, select: { employeeId: true } });
    const res = await tx.vehicleDay.deleteMany({ where: { id: vd.id, version: input.version } });
    if (res.count !== 1) throw conflict("Das Fahrzeug wurde inzwischen von jemand anderem geändert. Die Ansicht wird aktualisiert.");
    await audit(tx, {
      userId: actorId,
      action: "vehicle.release",
      entityType: "VehicleDay",
      entityId: vd.id,
      date: input.date,
      summary: `${vd.vehicle.licensePlate} für ${formatDayShort(input.date)} freigegeben (${vd._count.crew} Personen zurück in den Pool, ${vd._count.assignments} Einsätze entfernt)`,
    });
    await syncWeek(tx, actorId, input.date, crewBefore.map((c) => ({ employeeId: c.employeeId, fromVehicleId: input.vehicleId, toVehicleId: null })), releaseMessages);
  });
  return finish(actorId, [input.date], releaseMessages, []);
}

// ---------------------------------------------------------------------------
// Tagesübergreifend: Fahrzeug verschieben/kopieren, Tag übernehmen
// ---------------------------------------------------------------------------

/** Besatzung in einen Ziel-Fahrzeug-Tag übernehmen; Abwesende/anderweitig Eingeteilte werden ausgelassen */
async function copyCrewInto(
  tx: Tx,
  actorId: string,
  targetVdId: string,
  toDate: string,
  crew: {
    employeeId: string;
    employee: { firstName: string; lastName: string; shortName: string; active: boolean; assignable?: boolean; availableFrom: string | null; availableUntil: string | null; workDays: string | null };
  }[],
  skipped: { absent: string[]; busy: string[] },
) {
  let added = 0;
  for (const c of crew) {
    if (!c.employee.active || c.employee.assignable === false) continue;
    if (!worksOn(c.employee, toDate)) {
      skipped.absent.push(`${c.employee.shortName} (arbeitsfrei)`);
      continue;
    }
    if (!isAvailableOn(c.employee, toDate)) {
      skipped.absent.push(`${c.employee.shortName} (nicht im Betrieb)`);
      continue;
    }
    const abs = await absentOn(tx, c.employeeId, toDate);
    if (abs) {
      skipped.absent.push(`${c.employee.shortName} (${abs.type.code})`);
      continue;
    }
    const taken = await tx.crewMember.findUnique({
      where: { date_employeeId: { date: toDate, employeeId: c.employeeId } },
      include: { vehicleDay: { include: { vehicle: true } } },
    });
    if (taken) {
      if (taken.vehicleDayId !== targetVdId) skipped.busy.push(`${c.employee.shortName} (schon auf ${taken.vehicleDay.vehicle.licensePlate})`);
      continue;
    }
    const count = await tx.crewMember.count({ where: { vehicleDayId: targetVdId } });
    await tx.crewMember.create({ data: { vehicleDayId: targetVdId, date: toDate, employeeId: c.employeeId, sortOrder: count, assignedById: actorId } });
    added++;
  }
  return added;
}

function skippedWarnings(skipped: { absent: string[]; busy: string[] }): string[] {
  const w: string[] = [];
  if (skipped.absent.length) w.push(`Ausgelassen, weil abwesend: ${skipped.absent.join(", ")}.`);
  if (skipped.busy.length) w.push(`Ausgelassen, weil schon eingeteilt: ${skipped.busy.join(", ")}.`);
  return w;
}

/** Fahrzeug inkl. Besatzung auf einen anderen Tag verschieben oder kopieren (optional auf eine Baustelle) */
export async function transferVehicle(actorId: string, input: z.infer<typeof vehicleTransferSchema>): Promise<PlanningResult> {
  if (input.fromDate === input.toDate) throw badRequest("Quell- und Zieltag sind identisch.");
  if (input.toSiteId && (input.startMin === undefined || input.endMin === undefined)) throw badRequest("Bitte ein Zeitfenster angeben.");
  const messages: string[] = [];
  const warnings: string[] = [];
  await db.$transaction(async (tx) => {
    const vehicle = await loadVehicle(tx, input.vehicleId);
    if (!vehicle.active) throw badRequest(`Fahrzeug ${vehicle.licensePlate} ist deaktiviert.`);
    await assertVehicleAvailable(tx, vehicle, input.toDate);
    const src = await tx.vehicleDay.findUnique({
      where: { date_vehicleId: { date: input.fromDate, vehicleId: input.vehicleId } },
      include: { crew: { include: { employee: true }, orderBy: { sortOrder: "asc" } }, assignments: true },
    });
    if ((src?.version ?? null) !== input.fromVersion) {
      throw conflict(`${vehicle.licensePlate} wurde am ${formatDayShort(input.fromDate)} inzwischen geändert. Die Ansicht wird aktualisiert.`);
    }
    const srcAssignment = input.assignmentId ? src?.assignments.find((a) => a.id === input.assignmentId) : null;
    if (input.assignmentId && !srcAssignment) throw conflict("Der Einsatz wurde inzwischen geändert. Die Ansicht wird aktualisiert.");

    // Ziel-Fahrzeug-Tag: mitgebrachte Besatzung statt Standard-Besatzung
    let target = await tx.vehicleDay.findUnique({ where: { date_vehicleId: { date: input.toDate, vehicleId: input.vehicleId } } });
    if (!target) {
      target = src && src.crew.length > 0 ? await tx.vehicleDay.create({ data: { date: input.toDate, vehicleId: input.vehicleId } }) : await ensureVehicleDay(tx, actorId, input.toDate, input.vehicleId, messages);
    }
    const skipped = { absent: [] as string[], busy: [] as string[] };
    const added = src ? await copyCrewInto(tx, actorId, target.id, input.toDate, src.crew, skipped) : 0;
    warnings.push(...skippedWarnings(skipped));

    let siteName = "";
    if (input.toSiteId) {
      assertNotRoom(vehicle);
      const site = await tx.site.findUnique({ where: { id: input.toSiteId } });
      if (!site || !site.active) throw badRequest("Bitte eine aktive Baustelle wählen.");
      siteName = site.name;
      await assertNoOverlap(tx, target.id, input.startMin!, input.endMin!);
      await tx.siteAssignment.create({
        data: {
          vehicleDayId: target.id,
          siteId: site.id,
          startMin: input.startMin!,
          endMin: input.endMin!,
          note: srcAssignment?.note ?? null,
          // fester Termin wandert beim Verschieben mit, beim Kopieren nicht
          ...(!input.copy && srcAssignment?.fixed ? { fixed: true, fixedTimeMin: input.fixedTimeMin !== undefined ? input.fixedTimeMin : srcAssignment.fixedTimeMin, fixedNote: srcAssignment.fixedNote } : {}),
          updatedById: actorId,
        },
      });
      warnings.push(...siteWarnings(site, input.toDate).map((w) => w.text));
    }
    await bumpVehicleDay(tx, target.id);
    const crewCount = await tx.crewMember.count({ where: { vehicleDayId: target.id } });
    if (crewCount > vehicle.seats) warnings.push(`${vehicle.licensePlate} ist am ${formatDayShort(input.toDate)} überbelegt (${crewCount}/${vehicle.seats}).`);
    await cleanupVehicleDay(tx, target.id);
    if (added > 0) await fillWeekFromDay(tx, actorId, input.toDate, messages, [input.vehicleId]);

    // Quelle aufräumen (nur beim Verschieben)
    if (!input.copy && src) {
      if (srcAssignment) {
        await tx.siteAssignment.delete({ where: { id: srcAssignment.id } });
        const remaining = await tx.siteAssignment.count({ where: { vehicleDayId: src.id } });
        if (remaining === 0) await tx.vehicleDay.delete({ where: { id: src.id } });
        else await bumpVehicleDay(tx, src.id);
      } else {
        await tx.vehicleDay.delete({ where: { id: src.id } });
      }
    }

    const verb = input.copy ? "kopiert" : "verschoben";
    await audit(tx, {
      userId: actorId,
      action: input.copy ? "vehicle.copy" : "vehicle.move",
      entityType: "VehicleDay",
      entityId: target.id,
      date: input.toDate,
      summary: `${vehicle.licensePlate} mit ${added} Person(en) von ${formatDayShort(input.fromDate)} nach ${formatDayShort(input.toDate)} ${verb}${
        siteName ? ` (Baustelle „${siteName}“, ${timeRange(input.startMin!, input.endMin!)})` : " (ohne Baustelle)"
      }`,
    });
  });
  return finish(actorId, [input.fromDate, input.toDate], messages, warnings);
}

/** Einteilung eines ganzen Tages auf einen anderen Tag übernehmen */
export async function copyDay(actorId: string, input: z.infer<typeof dayCopySchema>): Promise<PlanningResult> {
  if (input.fromDate === input.toDate) throw badRequest("Quell- und Zieltag sind identisch.");
  const messages: string[] = [];
  const warnings: string[] = [];
  await db.$transaction(async (tx) => {
    const src = await tx.vehicleDay.findMany({
      where: { date: input.fromDate },
      include: {
        vehicle: true,
        crew: { include: { employee: true }, orderBy: { sortOrder: "asc" } },
        assignments: { include: { site: true }, orderBy: { startMin: "asc" } },
      },
    });
    if (src.length === 0) throw badRequest(`Am ${formatDayShort(input.fromDate)} ist nichts eingeteilt.`);

    const [targetVehicles, targetAssignments] = await Promise.all([
      tx.vehicleDay.count({ where: { date: input.toDate } }),
      tx.siteAssignment.count({ where: { vehicleDay: { date: input.toDate } } }),
    ]);
    if (targetVehicles > 0 && !input.mode) {
      throw new ApiError(
        409,
        `Am ${formatDayShort(input.toDate)} sind bereits ${targetVehicles} Fahrzeug(e) mit ${targetAssignments} Einsatz/Einsätzen eingeteilt.`,
        "target_not_empty",
        { vehicles: targetVehicles, assignments: targetAssignments },
      );
    }
    if (input.mode === "replace") await tx.vehicleDay.deleteMany({ where: { date: input.toDate } });

    const skipped = { absent: [] as string[], busy: [] as string[] };
    const skippedOther: string[] = [];
    const siteWarn = new Set<string>();
    let vehicles = 0;
    let assignments = 0;
    let people = 0;
    for (const vd of src) {
      if (!vd.vehicle.active) {
        skippedOther.push(`${vd.vehicle.licensePlate} (deaktiviert)`);
        continue;
      }
      const block = await vehicleBlock(tx, vd.vehicle, input.toDate);
      if (block) {
        skippedOther.push(`${vd.vehicle.licensePlate} (${block.short})`);
        continue;
      }
      const target =
        (await tx.vehicleDay.findUnique({ where: { date_vehicleId: { date: input.toDate, vehicleId: vd.vehicleId } } })) ??
        (await tx.vehicleDay.create({ data: { date: input.toDate, vehicleId: vd.vehicleId, note: vd.note } }));
      const existing = await tx.siteAssignment.findMany({ where: { vehicleDayId: target.id } });
      for (const a of vd.assignments) {
        if (!a.site.active) {
          skippedOther.push(`„${a.site.name}“ (deaktiviert)`);
          continue;
        }
        const clash = findOverlap(existing, a.startMin, a.endMin);
        if (clash) {
          skippedOther.push(`${vd.vehicle.licensePlate} ${timeRange(a.startMin, a.endMin)} „${a.site.name}“ (Zeit belegt)`);
          continue;
        }
        const created = await tx.siteAssignment.create({
          data: { vehicleDayId: target.id, siteId: a.siteId, startMin: a.startMin, endMin: a.endMin, note: a.note, updatedById: actorId },
        });
        existing.push(created);
        assignments++;
        for (const w of siteWarnings(a.site, input.toDate)) siteWarn.add(`„${a.site.name}“: ${w.text}`);
      }
      people += await copyCrewInto(tx, actorId, target.id, input.toDate, vd.crew, skipped);
      await bumpVehicleDay(tx, target.id);
      await cleanupVehicleDay(tx, target.id);
      vehicles++;
    }

    messages.push(
      `Einteilung von ${formatDayShort(input.fromDate)} nach ${formatDayShort(input.toDate)} übernommen${input.mode === "replace" ? " (Zieltag ersetzt)" : input.mode === "merge" ? " (zusammengeführt)" : ""}: ${vehicles} Fahrzeuge, ${assignments} Einsätze, ${people} Personen.`,
    );
    await fillWeekFromDay(tx, actorId, input.toDate, messages);
    warnings.push(...skippedWarnings(skipped));
    if (skippedOther.length) warnings.push(`Nicht übernommen: ${skippedOther.join(", ")}.`);
    warnings.push(...siteWarn);

    await audit(tx, {
      userId: actorId,
      action: "day.copy",
      entityType: "Day",
      entityId: input.toDate,
      date: input.toDate,
      summary: `${messages[0]}${skipped.absent.length ? ` Ausgelassen (abwesend): ${skipped.absent.join(", ")}.` : ""}`,
    });
  });
  return finish(actorId, [input.toDate], messages, warnings);
}

/** Abwesenheits-Hilfe für andere Module */
export { absenceOn };
