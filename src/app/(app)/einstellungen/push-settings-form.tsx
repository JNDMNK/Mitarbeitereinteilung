"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { PUSH_TYPE_INFO, PUSH_TYPES, type PushType } from "@/lib/push-types";

type Props = {
  pushEnabled: boolean;
  pushTypes: PushType[];
  pushDailyHour: number;
  vapidSubject: string | null;
  defaultSubject: string;
  stats: { devices: number; users: number; sent: number; failed: number; lastError: string | null };
};

/** Admin: welche Push-Benachrichtigungen genutzt werden */
export function PushSettingsForm(p: Props) {
  const [enabled, setEnabled] = useState(p.pushEnabled);
  const [types, setTypes] = useState<PushType[]>(p.pushTypes);
  const [hour, setHour] = useState(p.pushDailyHour);
  const [subject, setSubject] = useState(p.vapidSubject ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/settings/push", { method: "PUT", body: { pushEnabled: enabled, pushTypes: types, pushDailyHour: hour, vapidSubject: subject.trim() || null } });
      setMsg({ ok: true, text: "Gespeichert." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-muted">
        Jeder Benutzer schaltet Benachrichtigungen unter <Link href="/konto#benachrichtigungen" className="font-semibold text-brand-700 underline">Konto</Link> auf seinem Gerät selbst ein und kann einzelne Arten für sich abwählen. Auf dem iPhone geht das nur in der installierten App (iOS 16.4 oder neuer).
      </p>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
        <input type="checkbox" className="size-6 accent-brand-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Push-Benachrichtigungen verwenden
      </label>
      <fieldset disabled={!enabled} className="space-y-1 disabled:opacity-50">
        <legend className="mb-1 font-semibold">Diese Benachrichtigungen sind freigegeben:</legend>
        {PUSH_TYPES.map((t) => (
          <label key={t} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-1 py-1 hover:bg-slate-50">
            <input
              type="checkbox"
              className="mt-0.5 size-6 shrink-0 accent-brand-600"
              checked={types.includes(t)}
              onChange={(e) => setTypes((v) => (e.target.checked ? [...v, t] : v.filter((x) => x !== t)))}
            />
            <span className="min-w-0">
              <span className="font-semibold">
                {PUSH_TYPE_INFO[t].icon} {PUSH_TYPE_INFO[t].label}
              </span>
              <span className="block text-sm text-muted">
                {PUSH_TYPE_INFO[t].description} · <em>an: {PUSH_TYPE_INFO[t].audience}</em>
              </span>
              {t === "daily" && types.includes("daily") && (
                <span className="mt-1 flex items-center gap-2 text-sm">
                  Uhrzeit:
                  <select value={hour} onChange={(e) => setHour(Number(e.target.value))} className="min-h-10 rounded-lg border border-line bg-white px-2">
                    {Array.from({ length: 12 }, (_, i) => i + 12).map((h) => (
                      <option key={h} value={h}>
                        {h}:00 Uhr
                      </option>
                    ))}
                  </select>
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <details className="rounded-lg bg-slate-50 p-3 ring-1 ring-line">
        <summary className="cursor-pointer font-semibold">Erweitert</summary>
        <label className="mt-2 block text-sm">
          <span className="font-semibold">Kontakt für die Push-Dienste</span> (wird Apple/Google/Mozilla mitgeteilt)
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={p.defaultSubject}
            className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-white px-3"
            maxLength={200}
          />
        </label>
        <p className="mt-1 text-xs text-muted">Leer = Adresse der App ({p.defaultSubject}). Alternativ z. B. mailto:it@firma.de.</p>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          Speichern
        </Button>
        {msg && <span className={`text-sm font-semibold ${msg.ok ? "text-green-800" : "text-red-800"}`}>{msg.text}</span>}
      </div>
      <p className="text-sm text-muted">
        📱 {p.stats.devices} Gerät(e) von {p.stats.users} Benutzer(n) angemeldet · seit dem Start {p.stats.sent} zugestellt
        {p.stats.failed ? `, ${p.stats.failed} fehlgeschlagen` : ""}
        {p.stats.lastError ? ` (zuletzt: ${p.stats.lastError})` : ""}
      </p>
    </form>
  );
}
