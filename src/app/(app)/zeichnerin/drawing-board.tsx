"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { api, ApiClientError } from "@/lib/api-client";
import { formatDate } from "@/lib/dates";
import {
  DRAWING_PRIORITIES,
  DRAWING_PRIORITY_LABELS,
  DRAWING_PRIORITY_STYLE,
  DRAWING_STATUSES,
  DRAWING_STATUS_LABELS,
  asDrawingPriority,
  asDrawingStatus,
  compareDrawings,
  drawingDue,
  type DrawingDue,
  type DrawingStatus,
} from "@/lib/drawings";

export type DrawingRow = {
  id: string;
  projectNumber: string;
  title: string;
  dueDate: string | null;
  priority: string;
  status: string;
  filePath: string | null;
  note: string | null;
  active: boolean;
  doneAt: string | null;
  version: number;
  updatedAt: string;
  createdAt: string;
  createdByName: string | null;
};

const DUE_TONE: Record<DrawingDue["tone"], string> = {
  none: "",
  ok: "bg-slate-100 text-slate-700",
  soon: "bg-amber-100 text-amber-900",
  today: "bg-red-100 text-red-800",
  overdue: "bg-red-600 text-white",
  done: "bg-slate-100 text-slate-500",
};
const STATUS_CHIP: Record<DrawingStatus, string> = {
  OPEN: "bg-amber-100 text-amber-900 ring-amber-400",
  IN_PROGRESS: "bg-green-100 text-green-900 ring-green-500",
  DONE: "bg-slate-200 text-slate-700 ring-slate-400",
};
const STATUS_DOT: Record<DrawingStatus, string> = { OPEN: "bg-amber-500", IN_PROGRESS: "bg-green-600", DONE: "bg-slate-500" };
const PRIORITY_BORDER: Record<string, string> = { LOW: "#94a3b8", NORMAL: "#0ea5e9", HIGH: "#f59e0b", URGENT: "#dc2626" };

export function DrawingBoard({ tasks, canOrder, today }: { tasks: DrawingRow[]; canOrder: boolean; today: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Record<DrawingStatus, boolean>>({ OPEN: true, IN_PROGRESS: true, DONE: false });
  const [showWithdrawn, setShowWithdrawn] = useState(false);
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "open"; id: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const q = query.trim().toLowerCase();
  const matches = (t: DrawingRow) => !q || [t.projectNumber, t.title, t.filePath, t.note, t.createdByName].some((v) => v?.toLowerCase().includes(q));
  const live = tasks.filter((t) => t.active);
  const counts: Record<DrawingStatus, number> = { OPEN: 0, IN_PROGRESS: 0, DONE: 0 };
  for (const t of live) counts[asDrawingStatus(t.status)]++;
  const openTasks = live.filter((t) => asDrawingStatus(t.status) !== "DONE");
  const overdue = openTasks.filter((t) => drawingDue(t, today).tone === "overdue").length;
  const urgent = openTasks.filter((t) => t.priority === "URGENT").length;
  const withdrawn = tasks.filter((t) => !t.active);

  async function setStatus(t: DrawingRow, status: DrawingStatus) {
    if (status === t.status) return;
    setBusyId(t.id);
    setMessage(null);
    try {
      await api(`/api/drawing-tasks/${t.id}`, { method: "PATCH", body: { status, version: t.version } });
      setMessage({ tone: "success", text: `${t.projectNumber}: ${DRAWING_STATUS_LABELS[status]}.` });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof ApiClientError ? e.message : "Speichern fehlgeschlagen." });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const groups = DRAWING_STATUSES.filter((st) => shown[st]).map((st) => ({
    st,
    rows: live.filter((t) => asDrawingStatus(t.status) === st && matches(t)).sort(st === "DONE" ? (a, b) => ((a.doneAt ?? "") > (b.doneAt ?? "") ? -1 : 1) : compareDrawings),
  }));
  const withdrawnRows = showWithdrawn ? withdrawn.filter(matches) : [];
  const selected = dialog?.kind === "open" ? tasks.find((t) => t.id === dialog.id) : undefined;
  const done = (text: string) => (setMessage({ tone: "success", text }), setDialog(null), router.refresh());

  return (
    <div className="space-y-3">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {overdue > 0 && <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-bold text-white">🚩 {overdue} überfällig</span>}
        {urgent > 0 && <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-semibold text-red-800">❗ {urgent} dringend</span>}
        {canOrder && (
          <Button className="ml-auto" onClick={() => setDialog({ kind: "new" })}>
            + Neuer Auftrag
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-sm ring-1 ring-line md:p-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Projekt-Nr., Aufgabe, Pfad"
          aria-label="Aufträge suchen"
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 sm:w-72"
        />
        {DRAWING_STATUSES.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={shown[st]}
            onClick={() => setShown((v) => ({ ...v, [st]: !v[st] }))}
            className={`flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ring-1 ${shown[st] ? STATUS_CHIP[st] : "bg-white text-muted ring-line line-through"}`}
          >
            <span className={`size-2.5 rounded-full ${STATUS_DOT[st]}`} aria-hidden />
            {DRAWING_STATUS_LABELS[st]} ({counts[st]})
          </button>
        ))}
        {canOrder && withdrawn.length > 0 && (
          <button
            type="button"
            aria-pressed={showWithdrawn}
            onClick={() => setShowWithdrawn((v) => !v)}
            className={`flex min-h-10 items-center rounded-full px-3 text-sm font-semibold ring-1 ${showWithdrawn ? "bg-slate-200 text-slate-800 ring-slate-400" : "bg-white text-muted ring-line"}`}
          >
            zurückgezogen ({withdrawn.length})
          </button>
        )}
      </div>

      {live.length === 0 && withdrawnRows.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-line bg-white p-8 text-center text-muted">
          {canOrder ? "Noch keine Aufträge – über „+ Neuer Auftrag“ anlegen." : "Zurzeit keine Aufträge."}
        </div>
      ) : (
        <div className="space-y-5">
          {groups
            .filter((g) => g.rows.length > 0)
            .map((g) => (
              <section key={g.st}>
                <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
                  <span className={`size-3 rounded-full ${STATUS_DOT[g.st]}`} aria-hidden />
                  {g.st === "DONE" ? "Erledigt (letzte 60 Tage)" : g.st === "OPEN" ? "Offen" : "In Arbeit"} <span className="text-base font-normal text-muted">({g.rows.length})</span>
                </h2>
                <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {g.rows.map((t) => (
                    <li key={t.id}>
                      <TaskCard t={t} today={today} canOrder={canOrder} busy={busyId === t.id} onStatus={(s) => setStatus(t, s)} onOpen={() => setDialog({ kind: "open", id: t.id })} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          {withdrawnRows.length > 0 && (
            <section>
              <h2 className="mb-2 text-lg font-bold">Zurückgezogen</h2>
              <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {withdrawnRows.map((t) => (
                  <li key={t.id}>
                    <TaskCard t={t} today={today} canOrder={canOrder} busy={busyId === t.id} onStatus={(s) => setStatus(t, s)} onOpen={() => setDialog({ kind: "open", id: t.id })} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {groups.every((g) => g.rows.length === 0) && withdrawnRows.length === 0 && (
            <div className="rounded-xl border-2 border-dashed border-line bg-white p-8 text-center text-muted">Keine Aufträge für diese Filter.</div>
          )}
        </div>
      )}

      {dialog?.kind === "new" && <TaskForm onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === "open" && selected && canOrder && <TaskForm key={selected.id + selected.version} item={selected} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === "open" && selected && !canOrder && <WorkDialog key={selected.id + selected.version} item={selected} today={today} onClose={() => setDialog(null)} onSaved={done} />}
    </div>
  );
}

function TaskCard({
  t,
  today,
  canOrder,
  busy,
  onStatus,
  onOpen,
}: {
  t: DrawingRow;
  today: string;
  canOrder: boolean;
  busy: boolean;
  onStatus: (s: DrawingStatus) => void;
  onOpen: () => void;
}) {
  const status = asDrawingStatus(t.status);
  const priority = asDrawingPriority(t.priority);
  const due = drawingDue(t, today);
  return (
    <div
      className={`flex h-full flex-col gap-2 rounded-xl border-l-4 bg-white p-3 shadow-sm ring-1 ring-line ${status === "DONE" || !t.active ? "opacity-75" : ""}`}
      style={{ borderLeftColor: PRIORITY_BORDER[priority] }}
    >
      <button type="button" onClick={onOpen} className="flex items-start gap-2 text-left" title={canOrder ? "Bearbeiten" : "Details und Notiz"}>
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-sm font-semibold text-muted">Projekt {t.projectNumber}</span>
          <span className="block text-lg leading-tight font-bold break-words whitespace-pre-line">{t.title}</span>
        </span>
        <span className="shrink-0 rounded-lg border border-line px-2 py-1 text-sm">{canOrder ? "✏️" : "📝"}</span>
      </button>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${DRAWING_PRIORITY_STYLE[priority]}`}>{DRAWING_PRIORITY_LABELS[priority]}</span>
        {t.dueDate && (
          <span className={`rounded-full px-2 py-0.5 font-semibold ${DUE_TONE[due.tone]}`}>
            🚩 bis {formatDate(t.dueDate)}
            {due.tone !== "done" && ` · ${due.text}`}
          </span>
        )}
        {!t.active && <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold">zurückgezogen</span>}
      </div>
      {t.filePath && (
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 pt-2.5 font-mono text-xs break-all text-muted">📁 {t.filePath}</p>
          <CopyPathButton path={t.filePath} />
        </div>
      )}
      {t.note && <p className="line-clamp-2 text-sm whitespace-pre-line text-muted italic">{t.note}</p>}
      {t.createdByName && <p className="text-xs text-muted">von {t.createdByName}</p>}
      {t.active && (
        <div className="mt-auto pt-1">
          <StatusButtons status={status} busy={busy} onChange={onStatus} />
        </div>
      )}
    </div>
  );
}

/** Pfad mit einem Tipp in die Zwischenablage kopieren */
function CopyPathButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(path);
    } catch {
      // Ersatz für Seiten ohne Zugriff auf die Zwischenablage
      const el = document.createElement("textarea");
      el.value = path;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Pfad kopieren"
      title="Pfad kopieren"
      className={`flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-sm font-semibold ${copied ? "border-green-600 bg-green-50 text-green-800" : "border-line bg-white hover:bg-slate-50"}`}
    >
      <span aria-hidden>{copied ? "✓" : "📋"}</span>
      {copied ? "Kopiert" : "Kopieren"}
    </button>
  );
}

function StatusButtons({ status, busy, onChange }: { status: DrawingStatus; busy: boolean; onChange: (s: DrawingStatus) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Status">
      {DRAWING_STATUSES.map((st) => (
        <button
          key={st}
          type="button"
          disabled={busy}
          aria-pressed={st === status}
          onClick={() => onChange(st)}
          className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold ring-1 disabled:opacity-60 ${st === status ? `${STATUS_CHIP[st]} ring-2` : "bg-white ring-line hover:bg-slate-50"}`}
        >
          <span className={`size-2.5 shrink-0 rounded-full ${STATUS_DOT[st]}`} aria-hidden />
          {DRAWING_STATUS_LABELS[st]}
        </button>
      ))}
    </div>
  );
}

const textareaClass = "block w-full rounded-lg border border-line bg-white px-3 py-2 text-base";

/** Zeichnerin: Details lesen, Notiz ergänzen */
function WorkDialog({ item, today, onClose, onSaved }: { item: DrawingRow; today: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const due = drawingDue(item, today);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api(`/api/drawing-tasks/${item.id}`, { method: "PATCH", body: { note: f.get("note") || null, status: f.get("status"), version: item.version } });
      onSaved(`Auftrag ${item.projectNumber} gespeichert.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title={`Projekt ${item.projectNumber}`}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-base font-semibold whitespace-pre-line">{item.title}</p>
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Wichtigkeit</dt>
          <dd>
            <span className={`rounded-full px-2 py-0.5 font-semibold ${DRAWING_PRIORITY_STYLE[asDrawingPriority(item.priority)]}`}>{DRAWING_PRIORITY_LABELS[asDrawingPriority(item.priority)]}</span>
          </dd>
          <dt className="text-muted">Bis</dt>
          <dd>{item.dueDate ? `${formatDate(item.dueDate)}${due.text && due.tone !== "done" ? ` · ${due.text}` : ""}` : "–"}</dd>
          {item.filePath && (
            <>
              <dt className="text-muted">Dateipfad</dt>
              <dd className="flex items-start gap-2">
                <span className="min-w-0 flex-1 pt-2.5 font-mono break-all">{item.filePath}</span>
                <CopyPathButton path={item.filePath} />
              </dd>
            </>
          )}
          {item.createdByName && (
            <>
              <dt className="text-muted">Von</dt>
              <dd>{item.createdByName}</dd>
            </>
          )}
        </dl>
        <Field label="Status">
          <Select name="status" defaultValue={item.status}>
            {DRAWING_STATUSES.map((st) => (
              <option key={st} value={st}>
                {DRAWING_STATUS_LABELS[st]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notiz">
          <textarea name="note" defaultValue={item.note ?? ""} maxLength={1000} rows={3} className={textareaClass} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Abbrechen
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Speichern …" : "Speichern"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Auftraggeber/Admin: anlegen und bearbeiten; statt Löschen wird zurückgezogen */
function TaskForm({ item, onClose, onSaved }: { item?: DrawingRow; onClose: () => void; onSaved: (msg: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      projectNumber: f.get("projectNumber"),
      title: f.get("title"),
      dueDate: f.get("dueDate") || null,
      priority: f.get("priority"),
      status: f.get("status"),
      filePath: f.get("filePath") || null,
      note: f.get("note") || null,
    };
    setBusy(true);
    setError(null);
    try {
      if (item) {
        await api(`/api/drawing-tasks/${item.id}`, { method: "PATCH", body: { ...body, version: item.version } });
        onSaved(`Auftrag ${body.projectNumber} gespeichert.`);
      } else {
        await api("/api/drawing-tasks", { body });
        onSaved(`Auftrag ${body.projectNumber} angelegt.`);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }

  async function setActive(active: boolean) {
    if (!item) return;
    if (!active && !confirm(`Auftrag ${item.projectNumber} zurückziehen? Er bleibt gespeichert und kann wieder aktiviert werden.`)) return;
    setBusy(true);
    try {
      await api(`/api/drawing-tasks/${item.id}`, { method: "PATCH", body: { active, version: item.version } });
      onSaved(`Auftrag ${item.projectNumber} ${active ? "wieder aktiviert" : "zurückgezogen"}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={item ? "Auftrag bearbeiten" : "Neuer Auftrag"}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Projekt-Nummer">
          <Input name="projectNumber" defaultValue={item?.projectNumber} required maxLength={50} className="font-mono" autoFocus={!item} />
        </Field>
        <Field label="Was ist zu tun?">
          <textarea name="title" defaultValue={item?.title} required maxLength={300} rows={3} className={textareaClass} placeholder="z. B. Schaltplan UV EG ändern, Grundriss aktualisieren" />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Bis wann (optional)">
            <Input type="date" name="dueDate" defaultValue={item?.dueDate ?? ""} />
          </Field>
          <Field label="Wie wichtig?">
            <Select name="priority" defaultValue={item?.priority ?? "NORMAL"}>
              {DRAWING_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {DRAWING_PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Dateipfad (optional)" hint="Wo die Datei gespeichert ist, z. B. \\server\Projekte\12345\Plan.dwg">
          <Input name="filePath" defaultValue={item?.filePath ?? ""} maxLength={500} className="font-mono" autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Status">
          <Select name="status" defaultValue={item?.status ?? "OPEN"}>
            {DRAWING_STATUSES.map((st) => (
              <option key={st} value={st}>
                {DRAWING_STATUS_LABELS[st]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notiz (optional)">
          <textarea name="note" defaultValue={item?.note ?? ""} maxLength={1000} rows={3} className={textareaClass} />
        </Field>
        <div className="flex flex-wrap justify-between gap-2">
          {item ? (
            item.active ? (
              <Button type="button" variant="secondary" onClick={() => setActive(false)} disabled={busy} className="text-red-700">
                Zurückziehen
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setActive(true)} disabled={busy}>
                Wieder aktivieren
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Speichern …" : "Speichern"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
