"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, apiUpload, ApiClientError } from "@/lib/api-client";
import { SITE_STATUS_LABELS, type SiteStatus } from "@/lib/constants";
import type { PreviewRow } from "@/server/services/site-import";

type Item = PreviewRow & { checked: boolean };
type Manager = { id: string; name: string };

const inputClass = "min-h-10 w-full min-w-0 rounded-lg border border-line bg-white px-2 text-[15px]";

/** ERP-Liste hochladen → prüfen/auswählen → importieren */
export function ImportWizard({ managers }: { managers: Manager[] }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showExisting, setShowExisting] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SiteStatus>("PLANNED");

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await apiUpload<{ rows: PreviewRow[] }>("/api/sites/import/preview", form);
      setItems(r.rows.map((x) => ({ ...x, checked: x.match === "new" && !x.closed })));
      setFileName(file.name);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Die Datei konnte nicht gelesen werden." });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const counts = useMemo(() => {
    const l = items ?? [];
    return {
      all: l.length,
      fresh: l.filter((i) => i.match === "new").length,
      exists: l.filter((i) => i.match === "exists").length,
      similar: l.filter((i) => i.match === "similar").length,
      closed: l.filter((i) => i.match !== "exists" && i.closed).length,
      checked: l.filter((i) => i.checked && i.match !== "exists").length,
    };
  }, [items]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter(
      (i) => (showExisting || i.match !== "exists") && (!q || [i.orderNumber, i.name, i.customer, i.address, i.handler].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [items, showExisting, query]);

  const update = (orderNumber: string, patch: Partial<Item>) => setItems((l) => l && l.map((i) => (i.orderNumber === orderNumber ? { ...i, ...patch } : i)));
  const setVisible = (checked: boolean) => {
    const keys = new Set(visible.filter((i) => i.match !== "exists").map((i) => i.orderNumber));
    setItems((l) => l && l.map((i) => (keys.has(i.orderNumber) ? { ...i, checked } : i)));
  };

  async function runImport() {
    if (!items) return;
    const chosen = items.filter((i) => i.checked && i.match !== "exists");
    const empty = chosen.find((i) => !i.name.trim());
    if (empty) {
      setMsg({ ok: false, text: `Projekt ${empty.orderNumber}: bitte einen Namen eintragen.` });
      return;
    }
    if (!confirm(`${chosen.length} Baustelle(n) anlegen?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ created: number; skipped: number }>("/api/sites/import", {
        method: "POST",
        body: {
          status,
          sites: chosen.map((i) => ({ orderNumber: i.orderNumber, name: i.name, address: i.address, customer: i.customer, managerId: i.managerId })),
        },
      });
      const done = new Set(chosen.map((i) => i.orderNumber));
      setItems((l) => l && l.map((i) => (done.has(i.orderNumber) ? { ...i, match: "exists", existingName: i.name, existingActive: true, checked: false } : i)));
      setMsg({ ok: true, text: `✓ ${r.created} Baustelle(n) angelegt${r.skipped ? `, ${r.skipped} waren inzwischen schon vorhanden` : ""}.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Import fehlgeschlagen." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-brand-600 px-4 font-semibold text-white hover:bg-brand-700 ${busy ? "opacity-60" : ""}`}>
            {busy && !items ? "Wird gelesen …" : items ? "📄 Andere Datei wählen" : "📄 Projektliste wählen"}
            <input ref={fileRef} type="file" accept=".pdf,.csv,.txt,application/pdf,text/csv" className="sr-only" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          {fileName && <span className="text-sm text-muted">{fileName}</span>}
        </div>
        <p className="mt-2 text-sm text-muted">
          Im ERP die Liste <strong>„Projekte-Suche“</strong> (z. B. Status „AB – Auftrag bestätigt“) als <strong>PDF drucken</strong> oder als <strong>CSV</strong> exportieren und hier hochladen.
          Abgeglichen wird über die <strong>Projekt-Nr.</strong>
        </p>
      </section>

      {msg && <p className={`rounded-lg px-3 py-2 font-semibold ${msg.ok ? "bg-green-50 text-green-900 ring-1 ring-green-200" : "bg-red-50 text-red-900 ring-1 ring-red-200"}`}>{msg.text}</p>}
      {msg?.ok && (
        <Link href="/stammdaten/baustellen" className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">
          Zu den Baustellen →
        </Link>
      )}

      {items && (
        <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-green-100 px-3 py-1 font-semibold text-green-900">🆕 {counts.fresh} neu</span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">✓ {counts.exists} schon vorhanden</span>
            {counts.similar > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-900">⚠️ {counts.similar} ähnlicher Name</span>}
            {counts.closed > 0 && <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-900">✕ {counts.closed} storniert/abgeschlossen</span>}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Suchen (Nr., Name, Kunde, Ort, Sachbearbeiter) …" className={inputClass} />
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-brand-600" checked={showExisting} onChange={(e) => setShowExisting(e.target.checked)} />
              vorhandene anzeigen ({counts.exists})
            </label>
            <div className="flex gap-1">
              <button type="button" onClick={() => setVisible(true)} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-slate-50">
                Alle
              </button>
              <button type="button" onClick={() => setVisible(false)} className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-slate-50">
                Keine
              </button>
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="py-6 text-center text-muted">{counts.fresh + counts.similar === 0 ? "🎉 Alle Projekte aus der Liste sind schon angelegt." : "Nichts gefunden."}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
              {visible.map((i) => (
                <ImportRow key={i.orderNumber} item={i} managers={managers} onChange={(p) => update(i.orderNumber, p)} />
              ))}
            </ul>
          )}

          <div className="sticky bottom-[calc(4.75rem_+_env(safe-area-inset-bottom))] flex flex-wrap items-center gap-3 rounded-lg bg-white/95 py-2 backdrop-blur md:bottom-0">
            <label className="flex items-center gap-2 text-sm">
              Status:
              <select value={status} onChange={(e) => setStatus(e.target.value as SiteStatus)} className="min-h-10 rounded-lg border border-line bg-white px-2">
                {(["PLANNED", "ACTIVE"] as const).map((s) => (
                  <option key={s} value={s}>
                    {SITE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <Button onClick={runImport} disabled={busy || counts.checked === 0}>
              📥 {counts.checked} Baustelle{counts.checked === 1 ? "" : "n"} importieren
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function ImportRow({ item: i, managers, onChange }: { item: Item; managers: Manager[]; onChange: (p: Partial<Item>) => void }) {
  const exists = i.match === "exists";
  return (
    <li className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 px-3 py-2.5 ${exists ? "bg-slate-50 text-muted" : i.checked ? "bg-white" : "bg-slate-50/60"}`}>
      <input
        type="checkbox"
        className="mt-2 size-6 accent-brand-600"
        checked={i.checked}
        disabled={exists}
        onChange={(e) => onChange({ checked: e.target.checked })}
        aria-label={`Projekt ${i.orderNumber} importieren`}
      />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-mono font-bold text-slate-900">{i.orderNumber}</span>
          {exists && (
            <span className="rounded bg-slate-200 px-1.5 text-xs font-semibold text-slate-700">
              vorhanden: „{i.existingName}“{i.existingActive === false ? " (inaktiv)" : ""}
            </span>
          )}
          {i.match === "similar" && <span className="rounded bg-amber-100 px-1.5 text-xs font-semibold text-amber-900">ähnlich wie „{i.existingName}“ – bitte prüfen</span>}
          {i.closed && !exists && <span className="rounded bg-red-100 px-1.5 text-xs font-semibold text-red-900">storniert/abgeschlossen</span>}
          {i.customer && <span className="truncate">· {i.customer}</span>}
          {i.handler && <span className="text-xs">· Sachb.: {i.handler}</span>}
        </div>
        {exists ? (
          <p className="truncate text-sm">
            {i.name}
            {i.address ? ` · ${i.address}` : ""}
          </p>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 lg:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_minmax(0,2fr)]">
            <input value={i.name} maxLength={100} onChange={(e) => onChange({ name: e.target.value, checked: true })} className={`${inputClass} font-semibold`} aria-label="Name der Baustelle" />
            <input value={i.address ?? ""} maxLength={200} onChange={(e) => onChange({ address: e.target.value || null })} placeholder="Adresse" className={inputClass} aria-label="Adresse" />
            <select value={i.managerId ?? ""} onChange={(e) => onChange({ managerId: e.target.value || null })} className={inputClass} aria-label="Meister">
              <option value="">– kein Meister –</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </li>
  );
}
