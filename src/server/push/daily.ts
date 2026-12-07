import "server-only";
import { addDays, berlinHour, diffDays, formatDayShort, todayIso } from "@/lib/dates";
import { isDayOff } from "@/lib/holidays";
import { formatMinutes } from "@/lib/time";
import { db } from "../db";
import { getMyAssignments } from "../services/my-assignments";
import { pushTypeEnabled, sendPush } from "./push";

/** Tagesvorschau: Einteilung für den nächsten Arbeitstag an alle Mitarbeiter mit Push */
export async function sendDailyPreview(today = todayIso()): Promise<number> {
  const users = await db.user.findMany({
    where: { active: true, employeeId: { not: null }, pushSubscriptions: { some: {} }, NOT: { pushMuted: { contains: "daily" } } },
    select: { id: true, employeeId: true },
  });
  let sent = 0;
  for (const u of users) {
    const days = await getMyAssignments(u.employeeId!, addDays(today, 1), 7);
    // nächster Tag, an dem gearbeitet wird oder etwas eingetragen ist
    const day = days.find((d) => d.vehicle || d.absence || (!d.dayOff && !isDayOff(d.date)));
    if (!day) continue;
    const when = day.date === addDays(today, 1) ? "Morgen" : diffDays(today, day.date) <= 7 ? "Nächster Arbeitstag" : "";
    let body: string;
    if (day.absence) body = `${day.absence.type.name}${day.absence.endDate > day.date ? ` bis ${formatDayShort(day.absence.endDate)}` : ""}`;
    else if (day.vehicle) {
      const label = day.vehicle.isRoom ? day.vehicle.name : day.vehicle.licensePlate;
      const sites = day.sites.length ? `${formatMinutes(day.sites[0].startMin)} · ${label} · ${day.sites.map((s) => s.name).join(", ")}` : `${label} · noch ohne Baustelle`;
      const mates = day.colleagues.map((c) => c.shortName);
      body = mates.length ? `${sites}\nmit ${mates.join(", ")}` : sites;
    } else body = "Noch nicht eingeteilt.";
    sent += await sendPush([u.id], "daily", { title: `🌙 ${when ? `${when}, ` : ""}${formatDayShort(day.date)}`, body, url: "/meine-einteilung", tag: "daily" });
  }
  return sent;
}

/** Morgens: offene Verteiler mit Fixtermin heute bis in 3 Tagen */
export async function sendDistributionReminder(today = todayIso()): Promise<number> {
  const due = await db.distribution.findMany({
    where: { status: { not: "DONE" }, dueDate: { gte: today, lte: addDays(today, 3) } },
    orderBy: [{ dueDate: "asc" }, { name: "asc" }],
    select: { name: true, dueDate: true },
  });
  if (due.length === 0) return 0;
  const users = await db.user.findMany({
    where: { active: true, OR: [{ role: "ADMIN" }, { role: { in: ["PLANNER", "EMPLOYEE"] }, distributionAccess: true }] },
    select: { id: true },
  });
  const lines = due.map((d) => {
    const n = diffDays(today, d.dueDate!);
    return `${n === 0 ? "heute" : n === 1 ? "morgen" : `in ${n} Tagen (${formatDayShort(d.dueDate!)})`}: ${d.name}`;
  });
  const today0 = due.filter((d) => d.dueDate === today).length;
  return sendPush(
    users.map((u) => u.id),
    "distribution",
    { title: today0 ? `🚩 ${today0 === 1 ? "1 Verteiler muss" : `${today0} Verteiler müssen`} heute raus` : "🚩 Verteiler-Fixtermine", body: lines.join("\n"), url: "/verteilerbau", tag: "distribution" },
    { urgent: today0 > 0 },
  );
}

const g = globalThis as unknown as { dailyPushStarted?: boolean };

/** alle 5 Minuten prüfen, ob eine tägliche Meldung fällig ist (einmal pro Tag, auch nach Neustart) */
export function startDailyPush() {
  if (g.dailyPushStarted) return;
  g.dailyPushStarted = true;
  const tick = async () => {
    const s = await db.appSettings.findUnique({ where: { id: 1 }, select: { pushDailyHour: true, lastDailyPush: true, lastDistributionPush: true } });
    if (!s) return;
    const today = todayIso();
    const hour = berlinHour();
    if (hour >= s.pushDailyHour && s.lastDailyPush !== today) {
      // erst als erledigt markieren (verhindert Doppelversand), dann senden
      const claimed = await db.appSettings.updateMany({ where: { id: 1, OR: [{ lastDailyPush: null }, { lastDailyPush: { not: today } }] }, data: { lastDailyPush: today } });
      if (claimed.count && (await pushTypeEnabled("daily"))) await sendDailyPreview(today);
    }
    // Verteiler: ab 6 Uhr, nicht mehr nach 12 Uhr nachholen
    if (hour >= 6 && hour < 12 && s.lastDistributionPush !== today) {
      const claimed = await db.appSettings.updateMany({ where: { id: 1, OR: [{ lastDistributionPush: null }, { lastDistributionPush: { not: today } }] }, data: { lastDistributionPush: today } });
      if (claimed.count && (await pushTypeEnabled("distribution"))) await sendDistributionReminder(today);
    }
  };
  const run = () => void tick().catch((err) => console.error("[push] Tägliche Meldung fehlgeschlagen:", err));
  setTimeout(run, 30_000).unref();
  setInterval(run, Number(process.env.PUSH_TICK_MS) || 5 * 60 * 1000).unref();
}
