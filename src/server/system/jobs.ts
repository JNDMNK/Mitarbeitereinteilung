import "server-only";

/** Laufzeit-Status der Hintergrundaufgaben (nur im Speicher; nach Neustart leer) */
export type JobName = "backup" | "sessions" | "cleanup";
export type JobState = { lastRun: number | null; lastOk: boolean | null; lastError: string | null; lastInfo: string | null; intervalMs: number; nextRun: number | null };

const g = globalThis as unknown as { jobStates?: Map<JobName, JobState>; serverStartedAt?: number };
g.serverStartedAt ??= Date.now();
const states = (g.jobStates ??= new Map());

export const JOB_LABELS: Record<JobName, string> = {
  backup: "Automatische Datensicherung",
  sessions: "Abgelaufene Sitzungen aufräumen",
  cleanup: "Automatisches Löschen & Verdichten",
};

/** Plant einen Lauf ein (für die Anzeige „nächster Lauf“) */
export function scheduleJob(name: JobName, firstInMs: number, intervalMs: number) {
  const s = states.get(name) ?? { lastRun: null, lastOk: null, lastError: null, lastInfo: null, intervalMs, nextRun: null };
  states.set(name, { ...s, intervalMs, nextRun: Date.now() + firstInMs });
}

/** Führt eine Aufgabe aus und merkt sich Ergebnis/Fehler */
export async function trackJob(name: JobName, fn: () => Promise<string | void>): Promise<void> {
  const s = states.get(name) ?? { lastRun: null, lastOk: null, lastError: null, lastInfo: null, intervalMs: 0, nextRun: null };
  try {
    const info = await fn();
    states.set(name, { ...s, lastRun: Date.now(), lastOk: true, lastError: null, lastInfo: info || null, nextRun: s.intervalMs ? Date.now() + s.intervalMs : null });
  } catch (err) {
    states.set(name, { ...s, lastRun: Date.now(), lastOk: false, lastError: (err as Error).message, nextRun: s.intervalMs ? Date.now() + s.intervalMs : null });
    void notifyAdmins(name, (err as Error).message);
    throw err;
  }
}

const lastAlert = new Map<JobName, number>();

/** Admins per Push informieren (höchstens alle 6 Stunden je Aufgabe) */
async function notifyAdmins(name: JobName, message: string) {
  const last = lastAlert.get(name) ?? 0;
  if (Date.now() - last < 6 * 60 * 60 * 1000) return;
  lastAlert.set(name, Date.now());
  try {
    const [{ db }, { sendPush }] = await Promise.all([import("../db"), import("../push/push")]);
    const admins = await db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
    await sendPush(
      admins.map((a) => a.id),
      "system",
      { title: `⚠️ ${JOB_LABELS[name]} fehlgeschlagen`, body: message.slice(0, 300), url: "/einstellungen/system", tag: `system-${name}` },
      { urgent: true },
    );
  } catch (err) {
    console.error("[push] Admin-Hinweis fehlgeschlagen:", err);
  }
}

export function jobStates(): { name: JobName; label: string; state: JobState | null }[] {
  return (Object.keys(JOB_LABELS) as JobName[]).map((name) => ({ name, label: JOB_LABELS[name], state: states.get(name) ?? null }));
}

export function serverStartedAt(): number {
  return g.serverStartedAt!;
}
