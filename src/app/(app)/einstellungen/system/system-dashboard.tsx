"use client";

import { APP_VERSION } from "@/lib/version";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api-client";
import { formatDate, formatDateTimeShort } from "@/lib/dates";
import type { SystemStatus, Tone } from "@/server/system/status";
import type { UpdateInfo } from "@/server/system/update-check";

const REFRESH_MS = 30_000;

// ---------------------------------------------------------------------------
// Formatierung
// ---------------------------------------------------------------------------

function bytes(n: number | null | undefined): string {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toLocaleString("de-DE", { maximumFractionDigits: i >= 2 ? 1 : 0 })} ${u[i]}`;
}

function duration(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} T ${h} Std`;
  if (h) return `${h} Std ${m} Min`;
  return `${m} Min`;
}

function ago(ms: number | string | null | undefined, now: number): string {
  if (!ms) return "–";
  const t = typeof ms === "string" ? Date.parse(ms) : ms;
  const diff = Math.round((now - t) / 1000);
  if (diff < 0) {
    const s = -diff;
    if (s < 3600) return `in ${Math.max(1, Math.round(s / 60))} Min`;
    if (s < 86400) return `in ${Math.round(s / 3600)} Std`;
    return `in ${Math.round(s / 86400)} T`;
  }
  if (diff < 60) return "gerade eben";
  if (diff < 3600) return `vor ${Math.round(diff / 60)} Min`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std`;
  return `vor ${Math.round(diff / 86400)} T`;
}

/** Gerät/Browser aus dem User-Agent – nur grob, zur Wiedererkennung */
function device(ua: string | null | undefined): string {
  if (!ua) return "unbekannt";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

const ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", PLANNER: "Einteiler", EMPLOYEE: "Mitarbeiter", DISPLAY: "Monitor" };

const TONE: Record<Tone, { dot: string; ring: string; bg: string; text: string; label: string }> = {
  ok: { dot: "bg-green-500", ring: "ring-green-200", bg: "bg-white", text: "text-green-800", label: "OK" },
  warn: { dot: "bg-amber-500", ring: "ring-amber-300", bg: "bg-amber-50", text: "text-amber-900", label: "Hinweis" },
  error: { dot: "bg-red-600", ring: "ring-red-300", bg: "bg-red-50", text: "text-red-800", label: "Problem" },
};

// ---------------------------------------------------------------------------
// Bausteine
// ---------------------------------------------------------------------------

function Dot({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) {
  return <span className={`inline-block size-3 shrink-0 rounded-full ${TONE[tone].dot} ${pulse && tone !== "ok" ? "animate-pulse" : ""}`} aria-label={TONE[tone].label} />;
}

function Tile({ href, tone, title, main, sub }: { href: string; tone: Tone; title: string; main: ReactNode; sub?: ReactNode }) {
  return (
    <a href={href} className={`block rounded-xl p-3 shadow-sm ring-1 transition hover:shadow-md ${TONE[tone].bg} ${TONE[tone].ring}`}>
      <div className="flex items-center gap-2 text-sm font-semibold text-muted">
        <Dot tone={tone} pulse />
        {title}
      </div>
      <div className="mt-1 text-lg leading-tight font-bold">{main}</div>
      {sub && <div className="mt-0.5 truncate text-sm text-muted">{sub}</div>}
    </a>
  );
}

function Card({ id, title, tone, children, actions, wide = false }: { id: string; title: string; tone?: Tone; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  return (
    <section id={id} className={`scroll-mt-20 rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5 ${wide ? "lg:col-span-2" : ""}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          {tone && <Dot tone={tone} />}
          {title}
        </h2>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 font-semibold break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Bar({ pct, tone }: { pct: number; tone: Tone }) {
  return (
    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${TONE[tone].dot}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
    </div>
  );
}

/** Knopf mit Rückmeldung; lädt danach die Seite neu */
function ActionButton({ label, busyLabel, run, confirmText, variant = "secondary" }: { label: string; busyLabel?: string; run: () => Promise<string>; confirmText?: string; variant?: "primary" | "secondary" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant={variant}
        disabled={busy}
        onClick={async () => {
          if (confirmText && !confirm(confirmText)) return;
          setBusy(true);
          setMsg(null);
          try {
            setMsg({ ok: true, text: await run() });
            router.refresh();
          } catch (e) {
            setMsg({ ok: false, text: e instanceof ApiClientError ? e.message : "Fehlgeschlagen." });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (busyLabel ?? "Bitte warten …") : label}
      </Button>
      {msg && <span className={`text-sm font-semibold ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Seite
// ---------------------------------------------------------------------------

export function SystemDashboard({ status: s, ownUserId }: { status: SystemStatus; ownUserId: string }) {
  const router = useRouter();
  const [tick, setTick] = useState(s.generatedAt);
  // neuer Server-Stand setzt die Uhr automatisch vor
  const now = Math.max(tick, s.generatedAt);
  const [auto, setAuto] = useState(true);

  // alle 30 s neu laden (nur sichtbar), Uhr für „vor x Min“ alle 15 s nachführen
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [auto, router]);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const memPct = s.server.memLimit ? Math.round((s.server.memUsed / s.server.memLimit) * 100) : 0;
  const onlineUsers = new Set(s.security.live.map((c) => c.userId)).size;
  const monitorsOnline = s.security.monitors.filter((m) => m.online).length;
  const failedJobs = s.jobs.filter((j) => j.state?.lastOk === false).length;
  const configIssues = s.checks.filter((c) => c.tone !== "ok").length;
  const maxDay = Math.max(1, ...s.activity.days.map((d) => d.count));

  return (
    <div className="space-y-4">
      {/* Kopfzeile: Aktualisierung */}
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>Stand {new Date(s.generatedAt).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
        <label className="flex min-h-10 cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-5 accent-brand-600" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          alle 30 s aktualisieren
        </label>
        <button type="button" className="min-h-10 rounded-lg px-2 font-semibold text-brand-700 hover:bg-brand-50" onClick={() => router.refresh()}>
          ↻ Jetzt aktualisieren
        </button>
      </div>

      {/* Ampel-Kacheln */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 md:grid-cols-[repeat(4,minmax(0,1fr))] md:gap-3">
        <Tile href="#server" tone={s.tones.server} title="Server" main={`läuft seit ${duration(s.server.uptimeSec)}`} sub={`Version ${APP_VERSION}`} />
        <Tile
          href="#sicherung"
          tone={s.tones.backup}
          title="Datensicherung"
          main={s.backup.last ? `zuletzt ${ago(s.backup.last.createdAt, now)}` : "keine Sicherung!"}
          sub={`${s.backup.count} Stück · ${bytes(s.backup.totalSize)}`}
        />
        <Tile
          href="#datenbank"
          tone={s.tones.storage}
          title="Speicher"
          main={s.database.diskUsedPct !== null ? `Platte ${s.database.diskUsedPct} % belegt` : "–"}
          sub={`Datenbank ${bytes(s.database.size + s.database.walSize)}`}
        />
        <Tile
          href="#benutzer"
          tone={s.tones.live}
          title="Live"
          main={`${onlineUsers} online`}
          sub={s.security.monitors.length ? `Monitor: ${monitorsOnline}/${s.security.monitors.length} verbunden` : `${s.security.live.length} Verbindung(en)`}
        />
        <Tile href="#sicherheit" tone={s.tones.security} title="Sicherheit" main={`${s.security.failedLogins24h} Fehlversuche`} sub={s.security.locked.length ? `${s.security.locked.length} Konto gesperrt` : "keine Sperren · 24 Std"} />
        <Tile href="#konfiguration" tone={s.tones.config} title="Konfiguration" main={configIssues ? `${configIssues} Hinweis(e)` : "alles in Ordnung"} sub={`${s.checks.length} Prüfungen`} />
        <Tile href="#aufgaben" tone={s.tones.jobs} title="Hintergrundaufgaben" main={failedJobs ? `${failedJobs} fehlgeschlagen` : "alle OK"} sub={`${s.jobs.length} Aufgaben`} />
        <Tile
          href="#update"
          tone={s.tones.update}
          title="Update"
          main={s.update.state === "available" ? "🆕 verfügbar" : s.update.state === "current" ? "aktuell" : "–"}
          sub={s.update.state === "available" && s.update.behind ? `${s.update.behind} Änderung(en) neuer` : s.update.state === "current" ? "neueste Version läuft" : "nicht geprüft"}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* 1. Server */}
        <Card id="server" title="🖥️ Server & Version" tone={s.tones.server}>
          <Rows
            rows={[
              ["Läuft seit", `${duration(s.server.uptimeSec)} (gestartet ${formatDateTimeShort(new Date(s.server.startedAt).toISOString())})`],
              ["Version", <span key="v"><strong>{APP_VERSION}</strong>{s.server.commit && <span className="ml-2 font-mono text-xs text-muted">({s.server.commit.slice(0, 7)})</span>}</span>],
              ["Gebaut am", s.server.buildDate ? formatDateTimeShort(s.server.buildDate) : "–"],
              ["Node.js", s.server.node],
              ["Container", s.server.hostname],
              [
                s.server.memIsContainer ? "Arbeitsspeicher (Container)" : "Arbeitsspeicher (Host)",
                <>
                  {bytes(s.server.memUsed)} von {bytes(s.server.memLimit)} ({memPct} %)
                  <Bar pct={memPct} tone={memPct > 90 ? "error" : memPct > 75 ? "warn" : "ok"} />
                </>,
              ],
              ["davon App", `${bytes(s.server.rss)} (Heap ${bytes(s.server.heap)})`],
              ["CPU App", s.server.cpu === null ? "wird gemessen …" : `${s.server.cpu} %`],
              ["Systemlast", `${s.server.load.toLocaleString("de-DE", { maximumFractionDigits: 2 })} (${s.server.cpus} Kerne)`],
            ]}
          />
        </Card>

        {/* 2. Datenbank */}
        <Card
          id="datenbank"
          title="🗄️ Datenbank & Speicher"
          tone={s.tones.storage}
          actions={
            <ActionButton
              label="🧹 Datenbank optimieren"
              busyLabel="Optimiere …"
              confirmText="Datenbank jetzt optimieren (VACUUM)? Das dauert meist nur wenige Sekunden; währenddessen kann kurz nicht gespeichert werden."
              run={async () => {
                const r = await api<{ ok: boolean }>("/api/system/vacuum", { method: "POST" });
                return r.ok ? "Optimiert." : "Nicht möglich (keine SQLite-Datenbank).";
              }}
            />
          }
        >
          <Rows
            rows={[
              [
                "Daten-Laufwerk",
                s.database.disk ? (
                  <>
                    {bytes(s.database.disk.total - s.database.disk.free)} von {bytes(s.database.disk.total)} belegt · {bytes(s.database.disk.free)} frei
                    <Bar pct={s.database.diskUsedPct ?? 0} tone={s.tones.storage} />
                  </>
                ) : (
                  "–"
                ),
              ],
              ["Datenbank", `${bytes(s.database.size)}${s.database.walSize ? ` + ${bytes(s.database.walSize)} WAL` : ""}`],
              ["Zuletzt optimiert", s.database.lastVacuumAt ? `${formatDateTimeShort(s.database.lastVacuumAt)} (${ago(s.database.lastVacuumAt, now)})` : "noch nie"],
              ["Datenbank-Stand", s.database.migrations.last ? <span className="font-mono text-xs">{s.database.migrations.last}</span> : "–"],
              [
                "Datensätze",
                <span key="c" className="font-normal">
                  {s.database.counts.employees} Mitarbeiter · {s.database.counts.vehicles} Fahrzeuge/Räume · {s.database.counts.sites} Baustellen · {s.database.counts.assignments} Einsätze ·{" "}
                  {s.database.counts.absences} Abwesenheiten · {s.database.counts.distributions} Verteilungen · {s.database.counts.users} Logins · {s.database.counts.auditEntries} Protokolleinträge
                </span>,
              ],
            ]}
          />
        </Card>

        {/* 3. Datensicherung */}
        <Card
          id="sicherung"
          title="💾 Datensicherung"
          tone={s.tones.backup}
          actions={
            <ActionButton
              variant="primary"
              label="💾 Jetzt sichern"
              busyLabel="Sichere …"
              run={async () => {
                await api("/api/system/backup", { method: "POST" });
                return "Sicherung angelegt.";
              }}
            />
          }
        >
          {s.tones.backup !== "ok" && (
            <p className={`mb-3 rounded-lg p-2 text-sm font-semibold ${TONE[s.tones.backup].bg} ${TONE[s.tones.backup].text}`}>
              {s.backup.last ? `⚠️ Die letzte Sicherung ist ${s.backup.ageHours} Stunden alt.` : "⚠️ Es gibt noch keine Datensicherung."} Bitte „Jetzt sichern“ und die Hintergrundaufgaben prüfen.
            </p>
          )}
          <Rows
            rows={[
              ["Letzte Sicherung", s.backup.last ? `${formatDateTimeShort(s.backup.last.createdAt)} (${ago(s.backup.last.createdAt, now)}) · ${bytes(s.backup.last.size)}` : "–"],
              ["Letzte automatische", s.backup.lastAuto ? `${formatDateTimeShort(s.backup.lastAuto.createdAt)} (${ago(s.backup.lastAuto.createdAt, now)})` : "–"],
              ["Nächste automatische", s.backup.nextAuto ? `${formatDate(s.backup.nextAuto)} (nachts, beim ersten Lauf nach 0 Uhr)` : s.backup.nextCheck ? `heute, ${ago(s.backup.nextCheck, now)}` : "beim nächsten Lauf"],
              ["Vorhanden", `${s.backup.count} Sicherung(en) · ${bytes(s.backup.totalSize)}`],
              ["Aufbewahrung", "automatische 14 Tage, manuelle 30 Tage"],
            ]}
          />
          <p className="mt-3 text-sm">
            <Link href="/einstellungen#sicherung" className="font-semibold text-brand-700 underline">
              Sicherungen herunterladen oder einspielen →
            </Link>
          </p>
        </Card>

        {/* 7. Update */}
        <UpdateCard update={s.update} running={s.server.commit} now={now} />

        {/* 4. Benutzer online */}
        <Card id="benutzer" title="👥 Gerade online" tone={s.tones.live} wide>
          {s.security.monitors.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {s.security.monitors.map((m) => {
                const stale = !m.online && m.lastSeen !== null && now - m.lastSeen > 10 * 60_000;
                const tone: Tone = m.online ? "ok" : stale || m.lastSeen === null ? "warn" : "ok";
                return (
                  <div key={m.id} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${TONE[tone].bg} ${TONE[tone].ring}`}>
                    <Dot tone={m.online ? "ok" : tone === "warn" ? "warn" : "ok"} pulse />
                    <span>
                      📺 <strong>{m.username}</strong>{" "}
                      {m.online ? `verbunden seit ${new Date(m.since!).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}` : m.lastSeen ? `offline – zuletzt ${ago(m.lastSeen, now)}` : "noch nie verbunden"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {s.security.live.length === 0 ? (
            <p className="text-sm text-muted">Gerade ist niemand mit der Live-Aktualisierung verbunden.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-semibold">Benutzer</th>
                    <th className="py-1 pr-3 font-semibold">Rolle</th>
                    <th className="py-1 pr-3 font-semibold">Gerät</th>
                    <th className="py-1 pr-3 font-semibold">IP</th>
                    <th className="py-1 font-semibold">verbunden</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {s.security.live.map((c) => (
                    <tr key={c.id}>
                      <td className="py-1.5 pr-3 font-semibold">
                        <span className="mr-1.5 inline-block size-2 rounded-full bg-green-500 align-middle" aria-hidden />
                        {c.username}
                        {c.userId === ownUserId && <span className="ml-1 font-normal text-muted">(du)</span>}
                      </td>
                      <td className="py-1.5 pr-3">{ROLE_LABEL[c.role] ?? c.role}</td>
                      <td className="py-1.5 pr-3">{device(c.userAgent)}</td>
                      <td className="py-1.5 pr-3 font-mono text-xs">{c.ip ?? "–"}</td>
                      <td className="py-1.5">{ago(c.since, now)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* 4b. Sicherheit */}
        <Card id="sicherheit" title="🔐 Anmeldungen & Sitzungen" tone={s.tones.security} wide>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <h3 className="mb-1 font-semibold">Gesperrte Konten</h3>
              {s.security.locked.length === 0 ? (
                <p className="text-sm text-muted">Keine.</p>
              ) : (
                <ul className="space-y-1.5">
                  {s.security.locked.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm ring-1 ring-red-200">
                      <span>
                        🔒 <strong>{u.username}</strong> bis {new Date(u.lockedUntil).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <ActionButton
                        label="Entsperren"
                        run={async () => {
                          await api(`/api/users/${u.id}/unlock`, { method: "POST" });
                          return "Entsperrt.";
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <h3 className="mt-4 mb-1 font-semibold">Fehlgeschlagene Anmeldungen (24 Std): {s.security.failedLogins24h}</h3>
              {s.security.failedRecent.length === 0 ? (
                <p className="text-sm text-muted">Keine.</p>
              ) : (
                <ul className="max-h-48 space-y-0.5 overflow-y-auto text-sm">
                  {s.security.failedRecent.map((f, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="shrink-0 font-mono text-xs text-muted">{formatDateTimeShort(f.at)}</span>
                      <span className="min-w-0 truncate">{f.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-1 font-semibold">Angemeldete Benutzer (aktive Sitzungen)</h3>
              <ul className="divide-y divide-line">
                {s.security.sessionUsers.map((u) => (
                  <li key={u.userId} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="min-w-0">
                      <strong>{u.username}</strong> <span className="text-muted">· {ROLE_LABEL[u.role] ?? u.role}</span>
                      <span className="block text-xs text-muted">
                        {u.count} Gerät(e) · zuletzt aktiv {ago(u.lastSeenAt, now)} · {[...new Set(u.agents.map(device))].join(", ")}
                      </span>
                    </span>
                    <ActionButton
                      label={u.userId === ownUserId ? "Andere Geräte abmelden" : "Abmelden"}
                      confirmText={
                        u.role === "DISPLAY"
                          ? `Monitor „${u.username}“ abmelden? Der Monitor muss danach neu angemeldet werden.`
                          : `Alle Sitzungen von „${u.username}“ beenden?${u.userId === ownUserId ? " (Diese Sitzung bleibt bestehen.)" : ""}`
                      }
                      run={async () => {
                        const r = await api<{ ended: number }>(`/api/system/sessions/${u.userId}`, { method: "DELETE" });
                        return `${r.ended} beendet.`;
                      }}
                    />
                  </li>
                ))}
                {s.security.sessionUsers.length === 0 && <li className="py-1.5 text-sm text-muted">Keine.</li>}
              </ul>
            </div>
          </div>
        </Card>

        {/* 5. Konfiguration */}
        <Card id="konfiguration" title="⚙️ Konfigurations-Check" tone={s.tones.config}>
          <ul className="space-y-2">
            {s.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-sm">
                <span className="mt-0.5">{c.tone === "ok" ? "✅" : c.tone === "warn" ? "⚠️" : "❌"}</span>
                <span className="min-w-0">
                  <strong>{c.label}:</strong> <span className="break-words">{c.text}</span>
                  {c.hint && c.tone !== "ok" && <span className="block text-muted">{c.hint}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        {/* 6. Hintergrundaufgaben */}
        <Card id="aufgaben" title="⏱️ Hintergrundaufgaben" tone={s.tones.jobs}>
          <ul className="divide-y divide-line">
            {s.jobs.map((j) => (
              <li key={j.name} className="py-2 text-sm">
                <div className="flex items-center gap-2 font-semibold">
                  <span>{j.state?.lastOk === false ? "❌" : j.state?.lastOk ? "✅" : "⏳"}</span>
                  {j.label}
                </div>
                <div className="pl-7 text-muted">
                  {j.state?.lastRun ? `zuletzt ${ago(j.state.lastRun, now)}` : "seit dem Start noch nicht gelaufen"}
                  {j.state?.nextRun ? ` · nächster Lauf ${ago(j.state.nextRun, now)}` : ""}
                  {j.state?.lastInfo && j.state.lastOk ? ` · ${j.state.lastInfo}` : ""}
                </div>
                {j.state?.lastError && <div className="mt-0.5 pl-7 font-semibold break-words text-red-700">Fehler: {j.state.lastError}</div>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Wird bei jedem Neustart zurückgesetzt. Alle Aufgaben laufen alle 6 Stunden.</p>
        </Card>

        {/* 7. Aktivität */}
        <Card id="aktivitaet" title="📈 Aktivität (14 Tage)" wide actions={<Link href="/protokoll" className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">Zum Protokoll →</Link>}>
          <div className="flex h-32 items-end gap-1" role="img" aria-label="Änderungen pro Tag">
            {s.activity.days.map((d) => {
              const wd = new Date(`${d.date}T12:00:00`).getDay();
              return (
                <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${formatDate(d.date)}: ${d.count} Änderungen`}>
                  <span className="text-[10px] text-muted">{d.count || ""}</span>
                  <div className={`w-full rounded-t ${wd === 0 || wd === 6 ? "bg-slate-300" : "bg-brand-600"}`} style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 3 : 1 }} />
                  <span className="text-[10px] text-muted">{d.date.slice(8, 10)}.</span>
                </div>
              );
            })}
          </div>
          {s.activity.topUsers.length > 0 && (
            <p className="mt-3 text-sm">
              <span className="text-muted">Am aktivsten: </span>
              {s.activity.topUsers.map((u, i) => (
                <span key={u.name}>
                  {i > 0 && " · "}
                  <strong>{u.name}</strong> ({u.count})
                </span>
              ))}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

function UpdateCard({ update, running, now }: { update: UpdateInfo; running: string | null; now: number }) {
  const tone: Tone = update.state === "available" ? "warn" : update.state === "error" ? "warn" : "ok";
  return (
    <Card
      id="update"
      title="🆕 Update"
      tone={tone}
      actions={
        update.state !== "disabled" && update.state !== "unknown-version" ? (
          <ActionButton
            label="↻ Jetzt prüfen"
            busyLabel="Prüfe …"
            run={async () => {
              const r = await api<UpdateInfo>("/api/system/update-check", { method: "POST" });
              return r.text;
            }}
          />
        ) : undefined
      }
    >
      <p className={`rounded-lg p-2 text-sm font-semibold ${update.state === "available" ? "bg-amber-50 text-amber-900" : update.state === "current" ? "bg-green-50 text-green-800" : "bg-slate-50 text-muted"}`}>
        {update.state === "available" ? "🆕 " : update.state === "current" ? "✅ " : ""}
        {update.text}
      </p>
      {"latest" in update && (
        <Rows
          rows={[
            ["Läuft", <span key="r"><strong>{APP_VERSION}</strong>{running && <span className="ml-2 font-mono text-xs text-muted">({running.slice(0, 7)})</span>}</span>],
            ["Neueste", <span key="l"><strong>{update.latest.version ?? "?"}</strong><span className="ml-2 font-mono text-xs text-muted">({update.latest.sha.slice(0, 7)})</span></span>],
            ["gebaut", `${formatDateTimeShort(update.latest.date)} (${ago(update.latest.date, now)})`],
            ["Letzte Änderung", <span key="m" className="font-normal">{update.latest.message || "–"}</span>],
            ["Geprüft", ago(update.checkedAt, now)],
          ]}
        />
      )}
      {update.state === "available" && update.latest.notes.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-semibold">Was ist neu?</p>
          {update.latest.notes.map((n) => (
            <div key={n.version} className="rounded-lg bg-slate-50 p-2 text-sm ring-1 ring-line">
              <p className="font-semibold">
                Version {n.version}
                {n.title && <span className="font-normal text-muted"> · {n.title}</span>}
              </p>
              <ul className="ml-4 list-disc">
                {n.items.map((it, i) => (
                  <li key={i}>{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {update.state === "available" && <p className="mt-3 text-sm">In Unraid unter „Docker“ beim Container auf <strong>„Apply Update“</strong> klicken (vorher wird automatisch nichts gelöscht; eine Sicherung schadet nie).</p>}
    </Card>
  );
}
