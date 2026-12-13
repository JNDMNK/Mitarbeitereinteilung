import "server-only";
import { z } from "zod";
import { todayIso } from "@/lib/dates";
import { db } from "../db";
import { publishChange } from "../events";

const ACTIONS = ["assignment.create", "assignment.update", "assignment.delete"];
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export type TeamChange = { id: string; createdAt: string; date: string | null; summary: string; action: string; by: string };

/** Änderungen, die Mitarbeiter selbst an der Einteilung gemacht haben (seit „gesehen“, höchstens 7 Tage) */
export async function listTeamChanges(userId: string): Promise<{ entries: TeamChange[]; open: number }> {
  const me = await db.user.findUnique({ where: { id: userId }, select: { teamChangesSeenAt: true } });
  const oldest = new Date(Date.now() - MAX_AGE_MS);
  const since = me?.teamChangesSeenAt && me.teamChangesSeenAt > oldest ? me.teamChangesSeenAt : oldest;
  const [rows, open] = await Promise.all([
    db.auditLog.findMany({
      where: { action: { in: ACTIONS }, createdAt: { gt: since }, user: { role: "EMPLOYEE" } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, createdAt: true, date: true, summary: true, action: true, user: { select: { username: true, employee: { select: { firstName: true, lastName: true } } } } },
    }),
    db.siteAssignment.count({ where: { selfPlanned: true, vehicleDay: { date: { gte: todayIso() } } } }),
  ]);
  return {
    open,
    entries: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      date: r.date,
      summary: r.summary,
      action: r.action,
      by: r.user?.employee ? `${r.user.employee.firstName} ${r.user.employee.lastName}` : (r.user?.username ?? "?"),
    })),
  };
}

export const teamChangesAckSchema = z.object({ assignmentId: z.string().min(1).max(64).optional() });

/** „✓ gesehen“: einzelnen Einsatz bestätigen oder alles (Liste leeren, alle Markierungen entfernen) */
export async function ackTeamChanges(userId: string, input: z.infer<typeof teamChangesAckSchema>) {
  if (input.assignmentId) {
    const a = await db.siteAssignment.update({ where: { id: input.assignmentId }, data: { selfPlanned: false }, select: { vehicleDay: { select: { date: true } } } }).catch(() => null);
    if (a) publishChange({ scope: "planning", userId, dates: [a.vehicleDay.date] });
    return { ok: true };
  }
  await db.user.update({ where: { id: userId }, data: { teamChangesSeenAt: new Date() } });
  const { count } = await db.siteAssignment.updateMany({ where: { selfPlanned: true }, data: { selfPlanned: false } });
  if (count) publishChange({ scope: "planning", userId });
  return { ok: true };
}
