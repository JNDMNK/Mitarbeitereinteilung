import "server-only";
import { db } from "../db";

export type TimelineSite = {
  id: string;
  name: string;
  customer: string | null;
  address: string | null;
  orderNumber: string | null;
  note: string | null;
  color: string;
  status: string;
  adHoc: boolean;
  startDate: string | null;
  endDate: string | null;
  version: number;
  /** zuständiger Meister */
  managerId: string | null;
  /** Tage im Zeitraum, an denen die Baustelle in der Planung eingeteilt ist */
  plannedDays: string[];
};

/** Aktive Baustellen mit hinterlegtem Zeitraum, die den Bereich von..bis berühren */
export async function getSiteTimeline(from: string, to: string): Promise<TimelineSite[]> {
  const sites = await db.site.findMany({
    where: {
      active: true,
      OR: [{ startDate: { not: null } }, { endDate: { not: null } }],
      AND: [
        // Beginn (bzw. Ende, wenn nur das bekannt ist) liegt vor dem Bereichsende …
        { OR: [{ startDate: { lte: to } }, { startDate: null, endDate: { lte: to } }] },
        // … und das Ende nicht vor dem Bereichsanfang (offenes Ende = läuft weiter)
        { OR: [{ endDate: null }, { endDate: { gte: from } }] },
      ],
    },
    select: {
      id: true,
      name: true,
      customer: true,
      address: true,
      orderNumber: true,
      note: true,
      color: true,
      status: true,
      adHoc: true,
      startDate: true,
      endDate: true,
      version: true,
      managerId: true,
    },
    orderBy: [{ startDate: "asc" }, { name: "asc" }],
  });
  if (sites.length === 0) return [];

  const assignments = await db.siteAssignment.findMany({
    where: { siteId: { in: sites.map((s) => s.id) }, vehicleDay: { date: { gte: from, lte: to } } },
    select: { siteId: true, vehicleDay: { select: { date: true } } },
  });
  const days = new Map<string, Set<string>>();
  for (const a of assignments) {
    const set = days.get(a.siteId) ?? new Set<string>();
    set.add(a.vehicleDay.date);
    days.set(a.siteId, set);
  }
  return sites.map((s) => ({ ...s, plannedDays: [...(days.get(s.id) ?? [])].sort() }));
}
