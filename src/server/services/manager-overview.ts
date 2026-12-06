import "server-only";
import { addDays, eachDay, isWeekend } from "@/lib/dates";
import { holidayName } from "@/lib/holidays";
import { fixedLabel, timeRange } from "@/lib/planning-logic";
import { buildDay, buildIndexes } from "@/lib/planning-view";
import { db } from "../db";
import { getPlanningData } from "./planning";

export type MOSite = {
  id: string;
  name: string;
  address: string | null;
  customer: string | null;
  orderNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  color: string;
  adHoc: boolean;
};
export type MOVehicle = { plate: string; name: string; time: string; fixed: string | null; note: string | null; crew: { name: string; quali: string }[]; warning: string | null };
export type MODay = {
  date: string;
  holiday: string | null;
  workday: boolean;
  sites: { siteId: string; vehicles: MOVehicle[]; people: number }[];
  /** laufende Baustellen ohne Einsatz an diesem (Arbeits-)Tag */
  unstaffed: string[];
};
export type MOEvent = { date: string; siteId: string; kind: "start" | "end" };

/** Läuft die Baustelle laut Zeitraum an diesem Tag? (offenes Ende = läuft weiter, erledigt = nein) */
function runsOn(s: MOSite, date: string): boolean {
  if (s.status === "DONE") return false;
  const start = s.startDate ?? s.endDate;
  if (!start || start > date) return false;
  return !s.endDate || s.endDate >= date;
}

/** Überblick für einen Meister: seine Baustellen, wer wann dort ist, was unbesetzt ist, was demnächst beginnt/endet */
export async function getManagerOverview(managerId: string, from: string, dayCount: number) {
  const to = addDays(from, dayCount - 1);
  const [manager, mySites, data] = await Promise.all([
    db.employee.findUnique({ where: { id: managerId }, select: { id: true, firstName: true, lastName: true, color: true, qualification: true } }),
    db.site.findMany({
      where: { managerId, active: true },
      select: { id: true, name: true, address: true, customer: true, orderNumber: true, startDate: true, endDate: true, status: true, color: true, adHoc: true },
      orderBy: [{ status: "asc" }, { startDate: "asc" }, { name: "asc" }],
    }),
    getPlanningData(from, to),
  ]);
  if (!manager) return null;

  const ids = new Set(mySites.map((s) => s.id));
  const idx = buildIndexes(data);
  const days: MODay[] = eachDay(from, to).map((date) => {
    const view = buildDay(data, idx, date);
    const holiday = holidayName(date);
    const workday = !isWeekend(date) && !holiday;
    const groups = view.sites.filter((g) => ids.has(g.site.id));
    const staffed = new Set(groups.map((g) => g.site.id));
    return {
      date,
      holiday,
      workday,
      sites: groups.map((g) => ({
        siteId: g.site.id,
        people: g.items.reduce((n, it) => n + it.crew.length, 0),
        vehicles: g.items.map((it) => ({
          plate: it.vehicle.licensePlate,
          name: it.vehicle.name,
          time: timeRange(it.assignment.startMin, it.assignment.endMin),
          fixed: fixedLabel(it.assignment),
          note: it.assignment.note,
          crew: it.crew.map((e) => ({ name: idx.names.get(e.id) ?? e.shortName, quali: e.qualification })),
          warning: it.crewWarnings.find((w) => w.level === "error")?.text ?? null,
        })),
      })),
      unstaffed: workday ? mySites.filter((s) => runsOn(s, date) && !staffed.has(s.id)).map((s) => s.id) : [],
    };
  });

  // Beginn/Ende in den nächsten 4 Wochen
  const horizon = addDays(from, 27);
  const events: MOEvent[] = [];
  for (const s of mySites) {
    if (s.status === "DONE") continue;
    if (s.startDate && s.startDate >= from && s.startDate <= horizon) events.push({ date: s.startDate, siteId: s.id, kind: "start" });
    if (s.endDate && s.endDate >= from && s.endDate <= horizon) events.push({ date: s.endDate, siteId: s.id, kind: "end" });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "start" ? -1 : 1));

  return {
    manager: { id: manager.id, name: `${manager.firstName} ${manager.lastName}`, color: manager.color, isMeister: manager.qualification === "MEISTER" },
    sites: mySites,
    days,
    events,
    from,
    to,
  };
}

/** Meister zur Auswahl für Einteiler/Admin */
export function listMeister() {
  return db.employee.findMany({
    where: { active: true, qualification: "MEISTER" },
    select: { id: true, firstName: true, lastName: true, color: true, _count: { select: { managedSites: { where: { active: true } } } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}
