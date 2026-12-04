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
    throw err;
  }
}

export function jobStates(): { name: JobName; label: string; state: JobState | null }[] {
  return (Object.keys(JOB_LABELS) as JobName[]).map((name) => ({ name, label: JOB_LABELS[name], state: states.get(name) ?? null }));
}

export function serverStartedAt(): number {
  return g.serverStartedAt!;
}
