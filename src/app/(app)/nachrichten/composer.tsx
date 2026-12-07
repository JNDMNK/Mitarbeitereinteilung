"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { formatDayShort } from "@/lib/dates";
import { fillTemplate } from "@/lib/message-templates";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import type { RecipientOption } from "@/server/services/messages";
import type { MessageTemplateItem } from "@/server/services/message-templates";

type Props = {
  date: string;
  recipients: RecipientOption[];
  selfId: string;
  max: number;
  preset: "planned" | null;
  presetIds: string[];
  /** Textanfang (z. B. aus der Planung) */
  presetText?: string;
  /** gewählte Mitarbeiter ohne Login */
  unreachable?: string[];
  templates?: MessageTemplateItem[];
};

/** Nachricht verfassen: Empfänger einzeln, nach Abteilung, alle oder "am Tag eingeteilt" */
export function Composer({ date, recipients, selfId, max, preset, presetIds, presetText = "", unreachable = [], templates: initialTemplates = [] }: Props) {
  const router = useRouter();
  const others = useMemo(() => recipients.filter((r) => r.userId !== selfId), [recipients, selfId]);
  const [selected, setSelected] = useState<Set<string>>(() => {
    if (preset === "planned") return new Set(others.filter((r) => r.planned).map((r) => r.userId));
    const valid = new Set(others.map((r) => r.userId));
    return new Set(presetIds.filter((id) => valid.has(id)));
  });
  const [body, setBody] = useState(presetText);
  const [important, setImportant] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [templates, setTemplates] = useState(initialTemplates);
  const [editTemplates, setEditTemplates] = useState(false);

  async function saveTemplate() {
    const title = window.prompt("Name der Vorlage (z. B. „Treffpunkt Lager“):")?.trim();
    if (!title) return;
    try {
      const t = await api<MessageTemplateItem>("/api/message-templates", { method: "POST", body: { title, body } });
      setTemplates((l) => [...l, t]);
      setMsg({ ok: true, text: `✓ Vorlage „${t.title}“ gespeichert.` });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  }

  async function removeTemplate(t: MessageTemplateItem) {
    if (!confirm(`Vorlage „${t.title}“ löschen?`)) return;
    try {
      await api(`/api/message-templates/${t.id}`, { method: "DELETE" });
      setTemplates((l) => l.filter((x) => x.id !== t.id));
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  }

  const departments = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string; ids: string[] }>();
    for (const r of others) {
      if (!r.department) continue;
      const d = m.get(r.department.id) ?? { ...r.department, ids: [] };
      d.ids.push(r.userId);
      m.set(d.id, d);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
  }, [others]);
  const plannedIds = others.filter((r) => r.planned).map((r) => r.userId);
  const visible = others.filter((r) => !query || r.name.toLowerCase().includes(query.toLowerCase()));
  const withoutPush = others.filter((r) => selected.has(r.userId) && !r.hasPush).length;

  const setGroup = (ids: string[], on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  const allIn = (ids: string[]) => ids.length > 0 && ids.every((id) => selected.has(id));

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ recipients: number; pushed: number }>("/api/messages", { method: "POST", body: { body, important, userIds: [...selected] } });
      setMsg({ ok: true, text: `✓ An ${r.recipients} Empfänger geschickt${r.pushed ? ` – ${r.pushed}× als Push zugestellt` : ""}.` });
      setBody("");
      setImportant(false);
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const chip = (label: string, ids: string[], color?: string) => {
    const on = allIn(ids);
    return (
      <button
        key={label}
        type="button"
        disabled={ids.length === 0}
        onClick={() => setGroup(ids, !on)}
        aria-pressed={on}
        className={`flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-left text-sm font-semibold disabled:opacity-40 ${on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line bg-white hover:bg-slate-50"}`}
      >
        {color && <span className="size-3 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
        {label} <span className="text-xs text-muted">({ids.length})</span>
      </button>
    );
  };

  return (
    <form onSubmit={send} className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm font-semibold text-muted">Vorlagen:</span>
        {templates.map((t) =>
          editTemplates ? (
            <button
              key={t.id}
              type="button"
              onClick={() => removeTemplate(t)}
              className="flex min-h-10 items-center gap-1 rounded-full border border-red-300 bg-red-50 px-3 text-left text-sm font-semibold text-red-900 hover:bg-red-100"
              aria-label={`Vorlage ${t.title} löschen`}
            >
              ✕ {t.title}
            </button>
          ) : (
            <button
              key={t.id}
              type="button"
              title={t.body}
              onClick={() => setBody(fillTemplate(t.body, date).slice(0, max))}
              className="min-h-10 rounded-full border border-line bg-slate-50 px-3 text-left text-sm font-semibold hover:bg-brand-50"
            >
              {t.title}
            </button>
          ),
        )}
        {templates.length > 0 && (
          <button type="button" onClick={() => setEditTemplates((v) => !v)} className="min-h-10 rounded-full px-2 text-sm font-semibold text-muted hover:bg-slate-100">
            {editTemplates ? "Fertig" : "✎"}
            <span className="sr-only"> Vorlagen bearbeiten</span>
          </button>
        )}
      </div>
      <label className="block">
        <span className="sr-only">Nachricht</span>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={max}
          rows={4}
          required
          placeholder="z. B. Morgen 6:30 Uhr Treffpunkt Lager – Material für Kita mitnehmen."
          className="block w-full rounded-lg border border-line px-3 py-2 text-base"
        />
        <span className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          {body.trim() ? (
            <button type="button" onClick={saveTemplate} className="min-h-9 rounded-lg px-1 font-semibold text-brand-700 underline hover:bg-brand-50">
              ＋ Als Vorlage speichern
            </button>
          ) : (
            <span>Platzhalter in Vorlagen: {"{datum}"} = gewählter Tag, {"{heute}"}, {"{morgen}"}</span>
          )}
          <span className="ml-auto">
            {body.length}/{max}
          </span>
        </span>
      </label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-6 accent-red-600" checked={important} onChange={(e) => setImportant(e.target.checked)} />
        <span>
          <span className="font-semibold">❗ Wichtig</span> <span className="text-sm text-muted">(rot markiert, Push mit hoher Priorität)</span>
        </span>
      </label>

      <fieldset className="space-y-2">
        <legend className="mb-1 font-semibold">
          Empfänger <span className="font-normal text-muted">– {selected.size} gewählt</span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {chip("Alle", others.map((r) => r.userId))}
          {chip(`Eingeteilt ${formatDayShort(date)}`, plannedIds)}
          {departments.map((d) => chip(d.name, d.ids, d.color))}
          {selected.size > 0 && (
            <button type="button" onClick={() => setSelected(new Set())} className="min-h-10 rounded-full px-3 text-sm font-semibold text-muted hover:bg-slate-100">
              Keine
            </button>
          )}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
          <label className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0">Eingeteilt am:</span>
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && router.replace(`/nachrichten?datum=${e.target.value}`)}
              className="min-h-10 min-w-0 rounded-lg border border-line bg-white px-2"
            />
          </label>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name suchen …" className="min-h-10 w-full min-w-0 rounded-lg border border-line px-3" />
        </div>
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg ring-1 ring-line">
          {visible.map((r) => (
            <li key={r.userId}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1 hover:bg-slate-50">
                <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={selected.has(r.userId)} onChange={(e) => setGroup([r.userId], e.target.checked)} />
                {r.department && <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: r.department.color }} aria-hidden />}
                <span className="min-w-0 flex-1 truncate font-semibold">{r.name}</span>
                {r.role !== "EMPLOYEE" && <span className="shrink-0 text-xs text-muted">{ROLE_LABELS[r.role as Role] ?? r.role}</span>}
                {r.planned && <span className="shrink-0 rounded bg-green-100 px-1.5 text-xs font-semibold text-green-900" title="am gewählten Tag eingeteilt">eingeteilt</span>}
                {r.absent && <span className="shrink-0 rounded bg-amber-100 px-1.5 text-xs font-semibold text-amber-900">abwesend</span>}
                {!r.hasPush && (
                  <span className="text-xs text-muted" title="hat auf keinem Gerät Push aktiviert – sieht die Nachricht beim nächsten Öffnen der App">
                    📵
                  </span>
                )}
              </label>
            </li>
          ))}
          {visible.length === 0 && <li className="px-3 py-3 text-center text-sm text-muted">Niemand gefunden.</li>}
        </ul>
        <p className="text-xs text-muted">Nur Mitarbeiter mit eigenem Login. 📵 = kein Push aktiviert, sieht die Nachricht beim nächsten Öffnen der App.</p>
      </fieldset>

      {unreachable.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Ohne eigenen Login, daher nicht erreichbar: <strong>{unreachable.join(", ")}</strong>
        </p>
      )}
      {withoutPush > 0 && <p className="text-sm text-amber-900">📵 {withoutPush} der gewählten Empfänger {withoutPush === 1 ? "hat" : "haben"} (noch) keinen Push aktiviert.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || selected.size === 0 || !body.trim()}>
          📨 Senden{selected.size ? ` an ${selected.size}` : ""}
        </Button>
        {msg && <span className={`text-sm font-semibold ${msg.ok ? "text-green-800" : "text-red-800"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
