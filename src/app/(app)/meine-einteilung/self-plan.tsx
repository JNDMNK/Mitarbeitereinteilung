"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import { formatMinutes } from "@/lib/time";

export type SelfPlanSite = { id: string; name: string; address: string | null; customer: string | null; orderNumber: string | null };
export type SelfPlanEntry = { assignmentId: string; assignmentVersion: number; siteId: string; name: string; startMin: number; endMin: number; note: string | null; fixed: boolean };

const TIMES = Array.from({ length: 24 * 4 + 1 }, (_, i) => i * 15);

function TimeSelect({ label, value, onChange, min = 0 }: { label: string; value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <label className="flex flex-col text-sm font-semibold">
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 min-h-11 rounded-lg border border-line bg-white px-2 font-mono text-base">
        {TIMES.filter((t) => t >= min).map((t) => (
          <option key={t} value={t}>
            {t === 1440 ? "24:00" : formatMinutes(t)}
          </option>
        ))}
      </select>
    </label>
  );
}

function siteLabel(s: SelfPlanSite) {
  return [s.name, s.orderNumber && `Nr. ${s.orderNumber}`, s.address].filter(Boolean).join(" · ");
}

/** Formular für Neu/Ändern */
function EntryForm({
  sites,
  initial,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  sites: SelfPlanSite[];
  initial: { siteId: string; siteName?: string; startMin: number; endMin: number; note: string };
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (v: { siteId: string; startMin: number; endMin: number; note: string | null }) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [siteId, setSiteId] = useState(initial.siteId);
  const [startMin, setStartMin] = useState(initial.startMin);
  const [endMin, setEndMin] = useState(initial.endMin);
  const [note, setNote] = useState(initial.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // aktuelle Baustelle bleibt wählbar, auch wenn sie keine Stammdaten-Baustelle ist (freier Eintrag)
  const options = useMemo(() => {
    const list = initial.siteId && !sites.some((s) => s.id === initial.siteId) ? [{ id: initial.siteId, name: initial.siteName ?? "Aktuelle Baustelle", address: null, customer: null, orderNumber: null }, ...sites] : sites;
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => s.id === siteId || [s.name, s.address, s.customer, s.orderNumber].some((v) => v?.toLowerCase().includes(q)));
  }, [sites, query, siteId, initial.siteId, initial.siteName]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!siteId) return setError("Bitte eine Baustelle wählen.");
    if (endMin <= startMin) return setError("Das Ende muss nach dem Beginn liegen.");
    setBusy(true);
    try {
      await onSubmit({ siteId, startMin, endMin, note: note.trim() || null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-xl bg-brand-50 p-3 ring-1 ring-brand-200">
      <label className="flex flex-col text-sm font-semibold">
        Baustelle suchen
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name, Adresse, Kunde oder Projekt-Nr."
          className="mt-1 min-h-11 rounded-lg border border-line bg-white px-3 text-base font-normal"
        />
      </label>
      <select
        aria-label="Baustelle"
        value={siteId}
        onChange={(e) => setSiteId(e.target.value)}
        className="min-h-11 w-full rounded-lg border border-line bg-white px-2 text-base"
        required
      >
        <option value="">– Baustelle wählen ({options.length}) –</option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {siteLabel(s)}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <TimeSelect label="Von" value={startMin} onChange={(v) => (setStartMin(v), v >= endMin && setEndMin(Math.min(v + 60, 1440)))} />
        <TimeSelect label="Bis" value={endMin} onChange={setEndMin} min={startMin + 15} />
      </div>
      <label className="flex flex-col text-sm font-semibold">
        Hinweis (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="mt-1 min-h-11 rounded-lg border border-line bg-white px-3 text-base font-normal" />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-brand-700 px-4 font-bold text-white hover:bg-brand-800 disabled:opacity-60">
          {busy ? "Speichern …" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-lg border border-line bg-white px-4 font-semibold hover:bg-slate-50">
          Abbrechen
        </button>
      </div>
    </form>
  );
}

/** Eigene Einteilung anpassen: Baustellen auf dem eigenen Fahrzeug eintragen, ändern, entfernen */
export function SelfPlanEditor({ date, entries, sites }: { date: string; entries: SelfPlanEntry[]; sites: SelfPlanSite[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"closed" | "list" | "new" | string>("closed");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    await api("/api/my-planning", { body });
    setMode("list");
    router.refresh();
  }

  async function remove(e: SelfPlanEntry) {
    if (!window.confirm(`„${e.name}“ (${formatMinutes(e.startMin)}–${formatMinutes(e.endMin)}) aus deiner Einteilung entfernen?`)) return;
    setError(null);
    setBusyId(e.assignmentId);
    try {
      await send({ action: "delete", id: e.assignmentId, version: e.assignmentVersion });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Entfernen fehlgeschlagen.");
    } finally {
      setBusyId(null);
    }
  }

  if (mode === "closed") {
    return (
      <button type="button" onClick={() => setMode("list")} className="flex min-h-11 items-center rounded-lg border-2 border-dashed border-brand-600 px-4 font-semibold text-brand-700 hover:bg-brand-50">
        ✏️ Baustellen eintragen / ändern
      </button>
    );
  }

  const last = entries.at(-1);
  const newStart = last ? Math.min(last.endMin, 1425) : 420;
  return (
    <section aria-label="Einteilung anpassen" className="space-y-2 rounded-xl border-2 border-brand-600 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">✏️ Einteilung anpassen</h3>
        <button type="button" onClick={() => setMode("closed")} className="min-h-11 rounded-lg px-3 font-semibold text-muted hover:bg-slate-100">
          Fertig
        </button>
      </div>
      {entries.length > 0 && (
        <ul className="space-y-2">
          {entries.map((e) =>
            mode === e.assignmentId ? (
              <li key={e.assignmentId}>
                <EntryForm
                  sites={sites}
                  initial={{ siteId: e.siteId, siteName: e.name, startMin: e.startMin, endMin: e.endMin, note: e.note ?? "" }}
                  submitLabel="Änderung speichern"
                  onCancel={() => setMode("list")}
                  onSubmit={(v) => send({ action: "update", id: e.assignmentId, version: e.assignmentVersion, ...v })}
                />
              </li>
            ) : (
              <li key={e.assignmentId} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <span className="font-mono font-bold">
                  {formatMinutes(e.startMin)}–{formatMinutes(e.endMin)}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{e.name}</span>
                {e.fixed ? (
                  <span className="text-sm text-muted">📌 Fixtermin – nur der Einteiler</span>
                ) : (
                  <span className="flex gap-1">
                    <button type="button" onClick={() => (setError(null), setMode(e.assignmentId))} className="min-h-11 rounded-lg bg-white px-3 font-semibold ring-1 ring-line hover:bg-brand-50">
                      Ändern
                    </button>
                    <button
                      type="button"
                      disabled={busyId === e.assignmentId}
                      onClick={() => remove(e)}
                      className="min-h-11 rounded-lg bg-white px-3 font-semibold text-red-700 ring-1 ring-line hover:bg-red-50 disabled:opacity-60"
                      aria-label={`${e.name} entfernen`}
                    >
                      ✕ Entfernen
                    </button>
                  </span>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {mode === "new" ? (
        <EntryForm
          sites={sites}
          initial={{ siteId: "", startMin: newStart, endMin: Math.min(newStart + (last ? 120 : 540), 1440), note: "" }}
          submitLabel="Eintragen"
          onCancel={() => setMode("list")}
          onSubmit={(v) => send({ action: "create", date, ...v })}
        />
      ) : (
        <button type="button" onClick={() => (setError(null), setMode("new"))} className="min-h-11 rounded-lg bg-brand-700 px-4 font-bold text-white hover:bg-brand-800">
          ＋ Baustelle eintragen
        </button>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800">
          {error}
        </p>
      )}
      <p className="text-xs text-muted">Änderungen sieht der Einteiler sofort; deine Mitfahrer bekommen eine Benachrichtigung. Fahrzeug und Mitfahrer legt weiterhin der Einteiler fest.</p>
    </section>
  );
}
