import "server-only";
import * as webpush from "web-push";
import { parsePushTypes, type PushType } from "@/lib/push-types";
export { isAllowedEndpoint } from "@/lib/push-types";
import { db } from "../db";
import { env } from "../env";

export type PushPayload = {
  title: string;
  body: string;
  /** Seite, die beim Antippen geöffnet wird */
  url?: string;
  /** gleiche Kennung ersetzt eine ältere Meldung auf dem Gerät */
  tag?: string;
};

/** Laufzeit-Statistik für die Systemübersicht (nur im Speicher) */
type PushStats = { sent: number; failed: number; removed: number; lastSentAt: number | null; lastError: string | null };
const g = globalThis as unknown as { pushStats?: PushStats; vapidCache?: { publicKey: string; privateKey: string; subject: string } };
const stats = (g.pushStats ??= { sent: 0, failed: 0, removed: 0, lastSentAt: null, lastError: null });
export function pushStats(): PushStats {
  return { ...stats };
}

export function defaultSubject(): string {
  const origin = env().appOrigin;
  // Apple verlangt eine echte Kontaktadresse; die eigene https-Adresse ist gültig
  return origin.startsWith("https://") ? origin : "mailto:push@example.invalid";
}

/** VAPID-Schlüssel laden; beim ersten Gebrauch erzeugen und speichern */
export async function getVapid(): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  if (g.vapidCache) return g.vapidCache;
  let s = await db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  if (!s.vapidPublicKey || !s.vapidPrivateKey) {
    const keys = webpush.generateVAPIDKeys();
    // nur setzen, wenn noch leer (zwei gleichzeitige Aufrufe)
    await db.appSettings.updateMany({ where: { id: 1, vapidPublicKey: null }, data: { vapidPublicKey: keys.publicKey, vapidPrivateKey: keys.privateKey } });
    s = await db.appSettings.findUniqueOrThrow({ where: { id: 1 } });
  }
  g.vapidCache = { publicKey: s.vapidPublicKey!, privateKey: s.vapidPrivateKey!, subject: s.vapidSubject?.trim() || defaultSubject() };
  return g.vapidCache;
}

/** nach Änderung der Einstellungen neu laden */
export function resetVapidCache() {
  g.vapidCache = undefined;
}

/** Ist diese Art vom Admin freigegeben? */
export async function pushTypeEnabled(type: PushType): Promise<boolean> {
  const s = await db.appSettings.findUnique({ where: { id: 1 }, select: { pushEnabled: true, pushTypes: true } });
  return !!s?.pushEnabled && parsePushTypes(s.pushTypes).includes(type);
}

type SubRow = { id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(sub: SubRow, body: string, vapid: { publicKey: string; privateKey: string; subject: string }, urgency: "normal" | "high", ttl: number) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body, {
      vapidDetails: vapid,
      TTL: ttl,
      urgency,
      timeout: 10_000,
    });
    stats.sent++;
    stats.lastSentAt = Date.now();
    await db.pushSubscription.update({ where: { id: sub.id }, data: { lastOkAt: new Date(), failures: 0 } }).catch(() => {});
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    stats.failed++;
    stats.lastError = `${status ?? ""} ${(err as Error).message}`.trim().slice(0, 300);
    // Abo abgelaufen / abgemeldet -> entfernen
    if (status === 404 || status === 410) {
      await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      stats.removed++;
    } else {
      const row = await db.pushSubscription.update({ where: { id: sub.id }, data: { failures: { increment: 1 } } }).catch(() => null);
      if (row && row.failures >= 10) {
        await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
        stats.removed++;
      }
    }
    return false;
  }
}

/**
 * Push an Benutzer senden (nie werfend – Fehler werden nur protokolliert).
 * Prüft Admin-Freigabe der Art und die persönliche Abschaltung.
 * `force` = Testmeldung (ignoriert Freigaben).
 */
export async function sendPush(userIds: string[], type: PushType | "test", payload: PushPayload, opts: { urgent?: boolean; force?: boolean } = {}): Promise<number> {
  try {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return 0;
    if (type !== "test" && !opts.force && !(await pushTypeEnabled(type))) return 0;
    const subs = await db.pushSubscription.findMany({
      where: {
        userId: { in: ids },
        user: { active: true, ...(type !== "test" ? { NOT: { pushMuted: { contains: type } } } : {}) },
      },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (subs.length === 0) return 0;
    const vapid = await getVapid();
    const body = JSON.stringify({ ...payload, title: payload.title.slice(0, 120), body: payload.body.slice(0, 400), url: payload.url ?? "/" });
    // Nachrichten 3 Tage zustellbar, Hinweise 1 Tag
    const ttl = type === "message" ? 3 * 86_400 : 86_400;
    const results = await Promise.all(subs.map((s) => deliver(s, body, vapid, opts.urgent ? "high" : "normal", ttl)));
    return results.filter(Boolean).length;
  } catch (err) {
    console.error("[push] Versand fehlgeschlagen:", err);
    stats.lastError = (err as Error).message.slice(0, 300);
    return 0;
  }
}

/** Benutzer-IDs zu Mitarbeiter-IDs (nur aktive Logins) */
export async function usersOfEmployees(employeeIds: string[]): Promise<Map<string, string>> {
  if (employeeIds.length === 0) return new Map();
  const users = await db.user.findMany({ where: { employeeId: { in: employeeIds }, active: true }, select: { id: true, employeeId: true } });
  return new Map(users.map((u) => [u.employeeId!, u.id]));
}

/** Gerätename grob aus dem User-Agent */
export function deviceLabel(ua: string | null): string {
  if (!ua) return "Unbekanntes Gerät";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Gerät";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${os} · ${browser}`;
}
