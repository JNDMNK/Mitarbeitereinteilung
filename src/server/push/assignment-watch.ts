import "server-only";
import { addDays, eachDay, formatDayShort, todayIso } from "@/lib/dates";
import { formatMinutes } from "@/lib/time";
import { db } from "../db";
import { changeBus, type ChangeEvent } from "../events";
import { pushTypeEnabled, sendPush } from "./push";

/** gemeldet wird für heute + 6 Tage; der Stand wird für 14 Tage mitgeführt (neue Tage rücken still nach) */
const NOTIFY_DAYS = 7;
const TRACK_DAYS = 14;
/** gesammelt: Versand frühestens 2 Minuten nach der letzten Änderung, spätestens 6 Minuten nach der ersten */
const QUIET_MS = Number(process.env.PUSH_QUIET_MS) || 120_000;
const MAX_WAIT_MS = 360_000;

type Watch = { timer: NodeJS.Timeout | null; firstAt: number | null; actors: Set<string>; running: boolean; started: boolean };
const g = globalThis as unknown as { assignmentWatch?: Watch };
const w = (g.assignmentWatch ??= { timer: null, firstAt: null, actors: new Set(), running: false, started: false });

type DayInfo = { sig: string; text: string };

/** Stand der Einteilung je Mitarbeiter und Tag */
async function currentState(employeeIds: string[], from: string, to: string): Promise<Map<string, Map<string, DayInfo>>> {
  const crew = await db.crewMember.findMany({
    where: { employeeId: { in: employeeIds }, date: { gte: from, lte: to } },
    orderBy: { date: "asc" },
    select: {
      date: true,
      employeeId: true,
      vehicleDay: {
        select: {
          vehicle: { select: { licensePlate: true, name: true, kind: true } },
          assignments: { orderBy: { startMin: "asc" }, select: { startMin: true, endMin: true, fixed: true, fixedTimeMin: true, site: { select: { name: true } } } },
        },
      },
    },
  });
  const out = new Map<string, Map<string, DayInfo>>();
  for (const c of crew) {
    const v = c.vehicleDay.vehicle;
    const as = c.vehicleDay.assignments;
    const label = v.kind === "ROOM" ? v.name : v.licensePlate;
    const sig = `${label}|${as.map((a) => `${a.site.name}@${a.startMin}-${a.endMin}${a.fixed ? `!${a.fixedTimeMin ?? ""}` : ""}`).join(";")}`;
    const text = as.length
      ? `${label} · ${as.map((a) => a.site.name).join(", ")} (ab ${formatMinutes(as[0].startMin)})`
      : `${label}${v.kind === "ROOM" ? "" : " · noch ohne Baustelle"}`;
    const days = out.get(c.employeeId) ?? new Map<string, DayInfo>();
    const prev = days.get(c.date);
    days.set(c.date, prev ? { sig: `${prev.sig}+${sig}`, text: `${prev.text} + ${text}` } : { sig, text });
    out.set(c.employeeId, days);
  }
  return out;
}

/** Vergleicht den aktuellen Stand mit dem zuletzt gemeldeten und verschickt Meldungen */
export async function checkAssignmentChanges(actors: Set<string> = new Set()): Promise<number> {
  if (w.running) return 0;
  w.running = true;
  try {
    if (!(await pushTypeEnabled("assignment"))) {
      // abgeschaltet: gemerkten Stand verwerfen, damit beim Einschalten nichts Altes gemeldet wird
      await db.pushAssignmentState.deleteMany({});
      return 0;
    }
    const today = todayIso();
    const notifyTo = addDays(today, NOTIFY_DAYS - 1);
    const trackTo = addDays(today, TRACK_DAYS - 1);
    const users = await db.user.findMany({
      where: { active: true, employeeId: { not: null }, pushSubscriptions: { some: {} }, NOT: { pushMuted: { contains: "assignment" } } },
      select: { id: true, employeeId: true },
    });
    await db.pushAssignmentState.deleteMany({ where: { OR: [{ date: { lt: today } }, { employeeId: { notIn: users.map((u) => u.employeeId!) } }] } });
    if (users.length === 0) return 0;
    const empIds = users.map((u) => u.employeeId!);
    const [state, saved] = await Promise.all([
      currentState(empIds, today, trackTo),
      db.pushAssignmentState.findMany({ where: { employeeId: { in: empIds } }, select: { employeeId: true, date: true, sig: true } }),
    ]);
    const savedMap = new Map(saved.map((s) => [`${s.employeeId}|${s.date}`, s.sig]));
    const dates = eachDay(today, trackTo);
    const writes: { employeeId: string; date: string; sig: string }[] = [];
    let sent = 0;
    for (const u of users) {
      const emp = u.employeeId!;
      const days = state.get(emp);
      const changes: string[] = [];
      for (const date of dates) {
        const now = days?.get(date);
        const sig = now?.sig ?? "";
        const before = savedMap.get(`${emp}|${date}`);
        if (before === sig) continue;
        writes.push({ employeeId: emp, date, sig });
        // ohne gemerkten Stand (neu dabei / Tag rückt nach) still übernehmen
        if (before === undefined || date > notifyTo) continue;
        changes.push(`${formatDayShort(date)}: ${now ? now.text : "nicht mehr eingeteilt"}`);
      }
      // eigene Änderungen nicht melden
      const onlySelf = actors.size > 0 && [...actors].every((a) => a === u.id);
      if (changes.length && !onlySelf) {
        const body = changes.length > 3 ? `${changes.slice(0, 3).join("\n")}\n… und ${changes.length - 3} weitere Tage` : changes.join("\n");
        sent += await sendPush([u.id], "assignment", { title: "📅 Deine Einteilung wurde geändert", body, url: "/meine-einteilung", tag: "assignment" });
      }
    }
    if (writes.length) {
      await db.$transaction(
        writes.map((x) =>
          db.pushAssignmentState.upsert({ where: { employeeId_date: { employeeId: x.employeeId, date: x.date } }, update: { sig: x.sig }, create: x }),
        ),
      );
    }
    return sent;
  } finally {
    w.running = false;
  }
}

function run() {
  const actors = new Set(w.actors);
  w.timer = null;
  w.firstAt = null;
  w.actors.clear();
  void checkAssignmentChanges(actors).catch((err) => console.error("[push] Einteilung prüfen fehlgeschlagen:", err));
}

/** Prüfung einplanen (gesammelt) */
export function scheduleAssignmentCheck(actorId?: string, delayMs = QUIET_MS) {
  if (actorId) w.actors.add(actorId);
  const now = Date.now();
  w.firstAt ??= now;
  if (w.timer) clearTimeout(w.timer);
  const wait = Math.max(0, Math.min(delayMs, w.firstAt + MAX_WAIT_MS - now));
  w.timer = setTimeout(run, wait);
  w.timer.unref?.();
}

/** beim Serverstart: auf Planungsänderungen hören, stündlich nachziehen */
export function startAssignmentWatch() {
  if (w.started) return;
  w.started = true;
  changeBus.on("change", (e: ChangeEvent) => {
    if (e.scope === "planning") scheduleAssignmentCheck(e.userId);
  });
  setTimeout(run, 90_000).unref();
  setInterval(() => scheduleAssignmentCheck(undefined, 0), 60 * 60 * 1000).unref();
}
