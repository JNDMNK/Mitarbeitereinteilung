import "server-only";

/** Offene Live-Verbindungen (Server-Sent Events) – wer ist gerade online? */
export type LiveClient = { id: string; userId: string; username: string; role: string; userAgent: string | null; ip: string | null; since: number };

const g = globalThis as unknown as { liveClients?: Map<string, LiveClient>; liveLastSeen?: Map<string, number> };
const clients = (g.liveClients ??= new Map());
/** userId -> Zeitpunkt der zuletzt beendeten Verbindung */
const lastSeen = (g.liveLastSeen ??= new Map());

export function addLiveClient(c: LiveClient) {
  clients.set(c.id, c);
}

export function removeLiveClient(id: string) {
  const c = clients.get(id);
  if (!c) return;
  clients.delete(id);
  lastSeen.set(c.userId, Date.now());
}

export function liveClients(): LiveClient[] {
  return [...clients.values()].sort((a, b) => a.since - b.since);
}

export function liveLastSeen(userId: string): number | null {
  return lastSeen.get(userId) ?? null;
}
