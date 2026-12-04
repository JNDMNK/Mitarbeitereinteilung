import "server-only";
import { constants as fsConstants } from "node:fs";
import { access, readFile, stat, statfs } from "node:fs/promises";
import os from "node:os";
import Database from "better-sqlite3";
import { todayIso, addDays } from "@/lib/dates";
import { db } from "../db";
import { env } from "../env";
import { knownMigrations, appliedMigrations } from "../migrations";
import { liveDbPath, listBackups } from "../services/backup";
import { getSettings } from "../services/settings";
import { jobStates, serverStartedAt } from "./jobs";
import { liveClients, liveLastSeen } from "./live-clients";
import { checkForUpdate, type UpdateInfo } from "./update-check";

export type Tone = "ok" | "warn" | "error";
export type Check = { label: string; tone: Tone; text: string; hint?: string };

/** CPU-Auslastung des Prozesses seit dem letzten Aufruf */
const g = globalThis as unknown as { cpuSample?: { at: number; usage: NodeJS.CpuUsage } };
function cpuPercent(): number | null {
  const now = Date.now();
  const usage = process.cpuUsage();
  const prev = g.cpuSample;
  g.cpuSample = { at: now, usage };
  if (!prev || now - prev.at < 500) return null;
  const used = (usage.user - prev.usage.user + usage.system - prev.usage.system) / 1000;
  return Math.min(100, Math.round((used / (now - prev.at)) * 100));
}

async function readNum(file: string): Promise<number | null> {
  try {
    const v = (await readFile(file, "utf8")).trim();
    return v === "max" ? null : Number(v) || null;
  } catch {
    return null;
  }
}

async function fileSize(p: string): Promise<number> {
  try {
    return (await stat(p)).size;
  } catch {
    return 0;
  }
}

export type SystemStatus = Awaited<ReturnType<typeof getSystemStatus>>;

/** Alle Kennzahlen für die Admin-Systemübersicht */
export async function getSystemStatus(req: { host: string | null; proto: string | null; forwardedFor: boolean }) {
  const e = env();
  const now = Date.now();

  // --- Server -------------------------------------------------------------
  const mem = process.memoryUsage();
  const cgLimit = await readNum("/sys/fs/cgroup/memory.max");
  const cgUsed = await readNum("/sys/fs/cgroup/memory.current");
  const server = {
    startedAt: serverStartedAt(),
    uptimeSec: Math.round(process.uptime()),
    commit: process.env.APP_COMMIT || null,
    buildDate: process.env.APP_BUILD_DATE || null,
    node: process.version,
    rss: mem.rss,
    heap: mem.heapUsed,
    memLimit: cgLimit ?? os.totalmem(),
    memUsed: cgUsed ?? os.totalmem() - os.freemem(),
    memIsContainer: cgLimit !== null,
    cpu: cpuPercent(),
    load: os.loadavg()[0],
    cpus: os.cpus().length,
    hostname: os.hostname(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };

  // --- Datenbank & Speicher -------------------------------------------------
  let dbPath: string | null = null;
  let migrations = { applied: 0, known: knownMigrations().length, last: null as string | null };
  try {
    dbPath = liveDbPath();
    const raw = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const applied = appliedMigrations(raw).sort();
      migrations = { applied: applied.length, known: migrations.known, last: applied.at(-1) ?? null };
    } finally {
      raw.close();
    }
  } catch {
    /* keine SQLite-Datei */
  }
  const dbSize = dbPath ? await fileSize(dbPath) : 0;
  const walSize = dbPath ? await fileSize(`${dbPath}-wal`) : 0;
  let disk: { total: number; free: number } | null = null;
  try {
    const s = await statfs(e.dataDir);
    disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {
    disk = null;
  }
  const [employees, vehicles, sites, assignments, absences, auditEntries, users, distributions] = await Promise.all([
    db.employee.count({ where: { active: true } }),
    db.vehicle.count({ where: { active: true } }),
    db.site.count({ where: { active: true } }),
    db.siteAssignment.count(),
    db.absence.count(),
    db.auditLog.count(),
    db.user.count({ where: { active: true } }),
    db.distribution.count(),
  ]);
  const settings = await getSettings();
  const database = {
    path: dbPath,
    size: dbSize,
    walSize,
    disk,
    diskUsedPct: disk && disk.total ? Math.round(((disk.total - disk.free) / disk.total) * 100) : null,
    migrations,
    counts: { employees, vehicles, sites, assignments, absences, auditEntries, users, distributions },
    lastVacuumAt: settings.lastVacuumAt?.toISOString() ?? null,
  };

  // --- Datensicherung -------------------------------------------------------
  const backups = await listBackups();
  const lastBackup = backups[0] ?? null;
  const backupJob = jobStates().find((j) => j.name === "backup")?.state ?? null;
  const backup = {
    count: backups.length,
    totalSize: backups.reduce((s, b) => s + b.size, 0),
    last: lastBackup,
    lastAuto: backups.find((b) => b.name.startsWith("auto-")) ?? null,
    ageHours: lastBackup ? Math.round((now - Date.parse(lastBackup.createdAt)) / 3_600_000) : null,
    nextAuto: backups.some((b) => b.name === `auto-${todayIso()}.db`) ? `${addDays(todayIso(), 1)}` : null,
    nextCheck: backupJob?.nextRun ?? null,
  };

  // --- Benutzer & Sicherheit ------------------------------------------------
  const since24h = new Date(now - 24 * 3_600_000);
  const [failed, locked, sessions, displays] = await Promise.all([
    db.auditLog.findMany({ where: { action: "auth.login_failed", createdAt: { gte: since24h } }, select: { createdAt: true, summary: true }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.user.findMany({ where: { lockedUntil: { gt: new Date() } }, select: { id: true, username: true, lockedUntil: true, failedLogins: true } }),
    db.session.findMany({
      where: { expiresAt: { gt: new Date() } },
      select: { id: true, userId: true, lastSeenAt: true, createdAt: true, userAgent: true, ip: true, user: { select: { username: true, role: true } } },
      orderBy: { lastSeenAt: "desc" },
    }),
    db.user.findMany({ where: { role: "DISPLAY", active: true }, select: { id: true, username: true } }),
  ]);
  const live = liveClients();
  const perUser = new Map<string, { userId: string; username: string; role: string; count: number; lastSeenAt: string; agents: string[] }>();
  for (const s of sessions) {
    const cur = perUser.get(s.userId) ?? { userId: s.userId, username: s.user.username, role: s.user.role, count: 0, lastSeenAt: s.lastSeenAt.toISOString(), agents: [] };
    cur.count++;
    if (s.lastSeenAt.toISOString() > cur.lastSeenAt) cur.lastSeenAt = s.lastSeenAt.toISOString();
    if (s.userAgent && cur.agents.length < 3) cur.agents.push(s.userAgent);
    perUser.set(s.userId, cur);
  }
  const monitors = displays.map((d) => {
    const conns = live.filter((c) => c.userId === d.id);
    const lastSession = sessions.find((s) => s.userId === d.id)?.lastSeenAt.getTime() ?? null;
    const lastLive = liveLastSeen(d.id);
    const lastSeen = conns.length ? now : Math.max(lastLive ?? 0, lastSession ?? 0) || null;
    return { id: d.id, username: d.username, online: conns.length > 0, connections: conns.length, since: conns[0]?.since ?? null, lastSeen };
  });
  const security = {
    failedLogins24h: failed.length,
    failedRecent: failed.slice(0, 10).map((f) => ({ at: f.createdAt.toISOString(), text: f.summary })),
    locked: locked.map((u) => ({ ...u, lockedUntil: u.lockedUntil!.toISOString() })),
    sessionUsers: [...perUser.values()].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)),
    live: live.map((c) => ({ ...c })),
    monitors,
  };

  // --- Konfiguration --------------------------------------------------------
  const checks: Check[] = [];
  const appUrlSet = !!process.env.APP_URL;
  checks.push(
    !appUrlSet
      ? { label: "APP_URL", tone: "error", text: "nicht gesetzt", hint: "In der Docker-Vorlage APP_URL auf die externe Adresse setzen, z. B. https://einteilung.example.de" }
      : e.appUrl.protocol !== "https:"
        ? { label: "APP_URL", tone: "warn", text: `${e.appOrigin} (ohne https)`, hint: "Von außen nur über https erreichbar machen (Nginx Proxy Manager mit Zertifikat)." }
        : { label: "APP_URL", tone: "ok", text: e.appOrigin },
  );
  if (req.host) {
    const same = req.host.toLowerCase() === e.appUrl.host.toLowerCase();
    checks.push(
      same
        ? { label: "Aufgerufene Adresse", tone: "ok", text: `${req.host} passt zu APP_URL` }
        : { label: "Aufgerufene Adresse", tone: "warn", text: `${req.host} ≠ ${e.appUrl.host}`, hint: "Die Seite wird unter einer anderen Adresse aufgerufen als in APP_URL eingetragen. Anmelden und Speichern können dann scheitern." },
    );
  }
  if (e.appUrl.port && e.appUrl.port !== "443" && e.appUrl.protocol === "https:") {
    checks.push({ label: "Port in APP_URL", tone: "warn", text: `:${e.appUrl.port}`, hint: "APP_URL ohne Port eintragen, wenn die App über den Proxy auf 443 erreichbar ist." });
  }
  checks.push(e.secureCookies ? { label: "Sichere Cookies", tone: "ok", text: "aktiv (nur über https)" } : { label: "Sichere Cookies", tone: e.isProd ? "warn" : "ok", text: "aus", hint: "Wird automatisch aktiv, sobald APP_URL mit https:// beginnt." });
  checks.push(
    server.timezone === "Europe/Berlin"
      ? { label: "Zeitzone", tone: "ok", text: "Europe/Berlin" }
      : { label: "Zeitzone", tone: "warn", text: server.timezone, hint: "Variable TZ=Europe/Berlin setzen, sonst stimmen „heute“ und Uhrzeiten evtl. nicht." },
  );
  try {
    await access(e.dataDir, fsConstants.W_OK);
    checks.push({ label: "Daten-Ordner", tone: "ok", text: `${e.dataDir} beschreibbar` });
  } catch {
    checks.push({ label: "Daten-Ordner", tone: "error", text: `${e.dataDir} nicht beschreibbar`, hint: "Rechte des Unraid-Pfads prüfen (PUID/PGID)." });
  }
  checks.push(
    e.isProd && e.trustProxyHops === 0
      ? { label: "Proxy", tone: "warn", text: "TRUST_PROXY=0", hint: "Hinter Nginx Proxy Manager TRUST_PROXY=1 setzen, damit Login-Sperren und Protokoll die echte IP verwenden." }
      : { label: "Proxy", tone: "ok", text: `TRUST_PROXY=${e.trustProxyHops}` },
  );
  if (process.env.INITIAL_ADMIN_PASSWORD) {
    checks.push({ label: "Start-Passwort", tone: "warn", text: "INITIAL_ADMIN_PASSWORD ist noch gesetzt", hint: "Wird nur beim allerersten Start gebraucht – aus der Docker-Vorlage entfernen." });
  }
  checks.push(
    migrations.applied >= migrations.known
      ? { label: "Datenbank-Stand", tone: "ok", text: `${migrations.applied} Migrationen angewendet` }
      : { label: "Datenbank-Stand", tone: "error", text: `${migrations.known - migrations.applied} Migration(en) fehlen`, hint: "Container neu starten – Migrationen laufen beim Start automatisch." },
  );

  // --- Hintergrundaufgaben ---------------------------------------------------
  const jobs = jobStates();

  // --- Aktivität (14 Tage) ---------------------------------------------------
  const from = addDays(todayIso(), -13);
  const recent = await db.auditLog.findMany({
    where: { createdAt: { gte: new Date(`${from}T00:00:00`) } },
    select: { createdAt: true, action: true, user: { select: { username: true } } },
  });
  const byDay = new Map<string, number>();
  for (let i = 0; i < 14; i++) byDay.set(addDays(from, i), 0);
  const byUser = new Map<string, number>();
  for (const r of recent) {
    const d = todayIso(r.createdAt);
    if (byDay.has(d)) byDay.set(d, byDay.get(d)! + 1);
    if (!r.action.startsWith("auth.")) byUser.set(r.user?.username ?? "System", (byUser.get(r.user?.username ?? "System") ?? 0) + 1);
  }
  const activity = {
    days: [...byDay.entries()].map(([date, count]) => ({ date, count })),
    topUsers: [...byUser.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
  };

  // --- Update ---------------------------------------------------------------
  const update: UpdateInfo = await checkForUpdate(server.commit);

  // --- Ampeln ---------------------------------------------------------------
  const worst = (...t: Tone[]): Tone => (t.includes("error") ? "error" : t.includes("warn") ? "warn" : "ok");
  const tones = {
    server: worst(server.memLimit && server.memUsed / server.memLimit > 0.9 ? "warn" : "ok"),
    backup: backup.ageHours === null ? "error" : backup.ageHours > 48 ? "error" : backup.ageHours > 26 ? "warn" : ("ok" as Tone),
    storage: database.diskUsedPct === null ? "ok" : database.diskUsedPct >= 95 ? "error" : database.diskUsedPct >= 85 ? "warn" : ("ok" as Tone),
    live: monitors.some((m) => !m.online && m.lastSeen !== null && now - m.lastSeen > 10 * 60_000) ? "warn" : ("ok" as Tone),
    security: locked.length > 0 || failed.length >= 10 ? "warn" : ("ok" as Tone),
    config: worst(...checks.map((c) => c.tone)),
    jobs: jobs.some((j) => j.state?.lastOk === false) ? "error" : ("ok" as Tone),
    update: update.state === "available" ? "warn" : ("ok" as Tone),
  };

  return { generatedAt: now, server, database, backup, security, checks, jobs, activity, update, tones };
}
