"use client";

import { useState } from "react";
import { api } from "@/lib/api-client";

type Prefs = { hideWeekends: boolean; hideHolidays: boolean };

export function PreferencesForm(initial: Prefs) {
  const [prefs, setPrefs] = useState<Prefs>(initial);
  const [status, setStatus] = useState<string | null>(null);

  async function change(key: keyof Prefs, value: boolean) {
    setPrefs((p) => ({ ...p, [key]: value }));
    try {
      await api("/api/auth/prefs", { method: "PATCH", body: { [key]: value } });
      setStatus("Gespeichert");
    } catch {
      setPrefs((p) => ({ ...p, [key]: !value }));
      setStatus("Speichern fehlgeschlagen");
    }
  }

  return (
    <div className="space-y-1">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-6 accent-brand-600" checked={prefs.hideWeekends} onChange={(e) => change("hideWeekends", e.target.checked)} />
        <span>Samstag und Sonntag in der Planung ausblenden</span>
      </label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-6 accent-brand-600" checked={prefs.hideHolidays} onChange={(e) => change("hideHolidays", e.target.checked)} />
        <span>Feiertage in der Planung ausblenden</span>
      </label>
      {status && <p className="text-sm text-muted">{status}</p>}
    </div>
  );
}
