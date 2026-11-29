"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api-client";

/** Persönliches Kalender-Abo (iCal): Link erzeugen, kopieren, erneuern, abschalten */
export function IcalPanel({ initialUrl }: { initialUrl: string | null }) {
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const webcal = url ? url.replace(/^https?:\/\//, "webcal://") : null;

  async function create(renew: boolean) {
    if (renew && !confirm("Neuen Link erzeugen? Der bisherige Link funktioniert danach nicht mehr – das Abo muss im Kalender neu eingerichtet werden.")) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<{ url: string }>("/api/auth/ical", { method: "POST" });
      setUrl(res.url);
      setMsg({ tone: "success", text: renew ? "Neuer Link erzeugt." : "Kalender-Abo eingerichtet." });
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof ApiClientError ? err.message : "Fehlgeschlagen." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Deine Einsätze (mit Uhrzeit, Baustelle, Adresse und Kollegen) und Abwesenheiten automatisch im Handy- oder Outlook-Kalender – 30 Tage zurück und 90 Tage voraus. Der Kalender aktualisiert sich von selbst (je nach App alle 15 Minuten bis einige Stunden).
      </p>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {url ? (
        <>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="block w-full rounded-lg border border-line bg-slate-50 px-3 py-2 font-mono text-xs" aria-label="Abo-Link" />
          <div className="flex flex-wrap gap-2">
            <a href={webcal!} className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 font-semibold text-white hover:bg-brand-700">
              📅 Im Kalender abonnieren
            </a>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setMsg({ tone: "success", text: "Link kopiert." });
                } catch {
                  setMsg({ tone: "error", text: "Kopieren nicht möglich – bitte den Link oben markieren und kopieren." });
                }
              }}
            >
              Link kopieren
            </Button>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">So geht&apos;s</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
              <li>
                <strong>iPhone:</strong> „Im Kalender abonnieren“ antippen → „Abonnieren“. Klappt das nicht: Link kopieren → Einstellungen → Kalender → Accounts → Account hinzufügen → Andere → Kalenderabo hinzufügen → Link einfügen.
              </li>
              <li>
                <strong>Android / Google Kalender:</strong> Link kopieren, am PC calendar.google.com öffnen → „Weitere Kalender +“ → „Per URL“ → Link einfügen.
              </li>
              <li>
                <strong>Outlook:</strong> Kalender → „Kalender hinzufügen“ → „Aus dem Internet abonnieren“ → Link einfügen.
              </li>
            </ul>
          </details>
          <p className="text-xs text-muted">Der Link ist persönlich – nicht weitergeben. Wer ihn kennt, sieht deine Einteilung.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => void create(true)}>
              Neuen Link erzeugen
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                if (!confirm("Kalender-Abo abschalten? Der Link funktioniert danach nicht mehr.")) return;
                setBusy(true);
                try {
                  await api("/api/auth/ical", { method: "DELETE" });
                  setUrl(null);
                  setMsg({ tone: "success", text: "Kalender-Abo abgeschaltet." });
                } finally {
                  setBusy(false);
                }
              }}
            >
              Abo abschalten
            </Button>
          </div>
        </>
      ) : (
        <Button disabled={busy} onClick={() => void create(false)}>
          📅 Kalender-Abo einrichten
        </Button>
      )}
    </div>
  );
}
