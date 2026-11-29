import "server-only";
import { randomBytes } from "node:crypto";
import { addDays, berlinDayStart, todayIso } from "@/lib/dates";
import { fixedLabel, timeRange } from "@/lib/planning-logic";
import { db } from "../db";
import { env } from "../env";

/** Zeitraum im Abo: 30 Tage zurück, 90 Tage voraus */
const PAST_DAYS = 30;
const FUTURE_DAYS = 90;

export function icalUrl(token: string): string {
  const base = env().appUrl;
  return new URL(`/api/ical/${token}.ics`, base).toString();
}

/** Abo-Link des Benutzers (null = noch keiner); create/renew erzeugt einen neuen geheimen Schlüssel */
export async function getIcalToken(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { icalToken: true } });
  return u?.icalToken ?? null;
}
export async function renewIcalToken(userId: string) {
  const token = randomBytes(24).toString("base64url");
  await db.user.update({ where: { id: userId }, data: { icalToken: token } });
  return token;
}
export async function removeIcalToken(userId: string) {
  await db.user.update({ where: { id: userId }, data: { icalToken: null } });
}

// --- iCalendar (RFC 5545) ---------------------------------------------------
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Zeilen über 75 Byte falten (Folgezeilen beginnen mit Leerzeichen) */
function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch, "utf8") > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = ch;
    } else cur += ch;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (iso: string) => iso.replace(/-/g, "");
const at = (iso: string, min: number) => new Date(berlinDayStart(iso).getTime() + min * 60_000);

type Ev = { uid: string; stamp: Date; summary: string; start: string; end: string; allDay: boolean; location?: string | null; description?: string };

/** Kalender eines Benutzers über seinen geheimen Schlüssel (null = unbekannt/kein Mitarbeiter) */
export async function buildIcalForToken(token: string): Promise<{ name: string; ics: string } | null> {
  const user = await db.user.findUnique({
    where: { icalToken: token },
    select: { active: true, employee: { select: { id: true, firstName: true, lastName: true } } },
  });
  if (!user?.active || !user.employee) return null;
  const emp = user.employee;
  const from = addDays(todayIso(), -PAST_DAYS);
  const to = addDays(todayIso(), FUTURE_DAYS);
  const [crew, absences, settings] = await Promise.all([
    db.crewMember.findMany({
      where: { employeeId: emp.id, date: { gte: from, lte: to } },
      select: {
        date: true,
        vehicleDay: {
          select: {
            id: true,
            updatedAt: true,
            vehicle: { select: { kind: true, licensePlate: true, name: true } },
            crew: { select: { employee: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { sortOrder: "asc" } },
            assignments: {
              orderBy: { startMin: "asc" },
              select: {
                id: true,
                startMin: true,
                endMin: true,
                note: true,
                fixed: true,
                fixedTimeMin: true,
                fixedNote: true,
                updatedAt: true,
                site: { select: { name: true, address: true, orderNumber: true, customer: true, note: true } },
              },
            },
          },
        },
      },
    }),
    db.absence.findMany({
      where: { employeeId: emp.id, endDate: { gte: from }, startDate: { lte: to } },
      select: { id: true, startDate: true, endDate: true, note: true, updatedAt: true, type: { select: { name: true, code: true } } },
    }),
    db.appSettings.findUnique({ where: { id: 1 }, select: { companyName: true } }),
  ]);

  const events: Ev[] = [];
  for (const c of crew) {
    const vd = c.vehicleDay;
    const room = vd.vehicle.kind === "ROOM";
    const vehicleText = room ? `Raum: ${vd.vehicle.name}` : `Fahrzeug: ${vd.vehicle.licensePlate} (${vd.vehicle.name})`;
    const colleagues = vd.crew.filter((x) => x.employee.id !== emp.id).map((x) => `${x.employee.firstName} ${x.employee.lastName}`);
    const crewText = colleagues.length ? `Mit: ${colleagues.join(", ")}` : "";
    if (vd.assignments.length === 0) {
      events.push({
        uid: `vd-${vd.id}-${emp.id}`,
        stamp: vd.updatedAt,
        summary: room ? `🏠 ${vd.vehicle.name}` : `🚐 ${vd.vehicle.licensePlate} (noch ohne Baustelle)`,
        start: dateOnly(c.date),
        end: dateOnly(addDays(c.date, 1)),
        allDay: true,
        description: [vehicleText, crewText].filter(Boolean).join("\n"),
      });
      continue;
    }
    for (const a of vd.assignments) {
      const pin = fixedLabel(a);
      events.push({
        uid: `as-${a.id}-${emp.id}`,
        stamp: a.updatedAt > vd.updatedAt ? a.updatedAt : vd.updatedAt,
        summary: `${pin ? `${pin} · ` : ""}${a.site.name} · ${vd.vehicle.licensePlate}`,
        start: utc(at(c.date, a.startMin)),
        end: utc(at(c.date, a.endMin)),
        allDay: false,
        location: a.site.address,
        description: [
          `${timeRange(a.startMin, a.endMin)} · ${vehicleText}`,
          crewText,
          pin ? `${pin} – fester Kundentermin${a.fixedNote ? `: ${a.fixedNote}` : ""}` : "",
          a.site.orderNumber ? `Projekt-Nr. ${a.site.orderNumber}` : "",
          a.site.customer ? `Kunde: ${a.site.customer}` : "",
          a.note ? `Hinweis: ${a.note}` : "",
          a.site.note ? `Baustelle: ${a.site.note}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      });
    }
  }
  for (const a of absences) {
    events.push({
      uid: `ab-${a.id}`,
      stamp: a.updatedAt,
      summary: `${a.type.code} ${a.type.name}`,
      start: dateOnly(a.startDate),
      end: dateOnly(addDays(a.endDate, 1)),
      allDay: true,
      description: a.note ?? undefined,
    });
  }

  const name = `Einteilung ${emp.firstName} ${emp.lastName}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${esc(settings?.companyName ?? "Einteilung")}//Mitarbeitereinteilung//DE`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`,
    "X-WR-TIMEZONE:Europe/Berlin",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@einteilung`,
      `DTSTAMP:${utc(e.stamp)}`,
      e.allDay ? `DTSTART;VALUE=DATE:${e.start}` : `DTSTART:${e.start}`,
      e.allDay ? `DTEND;VALUE=DATE:${e.end}` : `DTEND:${e.end}`,
      `SUMMARY:${esc(e.summary)}`,
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
      "TRANSP:" + (e.allDay ? "TRANSPARENT" : "OPAQUE"),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return { name, ics: lines.map(fold).join("\r\n") + "\r\n" };
}
