"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { GanttChart, GanttNav, STATUS_STYLE, StatusChips, type GanttItem, type MonthsOption } from "@/components/gantt";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { api, ApiClientError } from "@/lib/api-client";
import { formatDate, formatRange } from "@/lib/dates";
import {
  DISTRIBUTION_STATUS_LABELS,
  DISTRIBUTION_STATUSES,
  asDistributionStatus,
  dueState,
  endsAfterDue,
  type DistributionStatus,
  type DueState,
} from "@/lib/distributions";

export type DistributionRow = {
  id: string;
  name: string;
  orderNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  dueDate: string | null;
  status: string;
  siteId: string | null;
  note: string | null;
  doneAt: string | null;
  version: number;
  updatedAt: string;
  site: { id: string; name: string; color: string } | null;
};
type SiteOption = { id: string; name: string };

const DEFAULT_COLOR = "#0891b2";
const DUE_TONE: Record<DueState["tone"], string> = {
  none: "",
  ok: "bg-slate-100 text-slate-700",
  soon: "bg-amber-100 text-amber-900",
  today: "bg-red-100 text-red-800",
  overdue: "bg-red-600 text-white",
  done: "bg-slate-100 text-slate-500",
};

function periodText(d: DistributionRow): string {
  if (d.startDate && d.endDate) return formatRange(d.startDate, d.endDate);
  if (d.startDate) return `ab ${formatDate(d.startDate)}`;
  if (d.endDate) return `bis ${formatDate(d.endDate)}`;
  return "noch kein Bauzeitraum";
}

/** Sortierung „was kommt als Nächstes“: Fixtermin, dann Baubeginn */
function nextKey(d: DistributionRow): string {
  return `${d.dueDate ?? "9999"}|${d.startDate ?? "9999"}|${d.name}`;
}

export function DistributionBoard({
  distributions,
  sites,
  canEdit,
  today,
  view,
  from,
  to,
  months,
}: {
  distributions: DistributionRow[];
  sites: SiteOption[];
  canEdit: boolean;
  today: string;
  view: "list" | "timeline";
  from: string;
  to: string;
  months: MonthsOption;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Record<DistributionStatus, boolean>>({ PLANNED: true, ACTIVE: true, DONE: false });
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "view"; id: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const q = query.trim().toLowerCase();
  const matches = (d: DistributionRow) => !q || [d.name, d.orderNumber, d.site?.name, d.note].some((v) => v?.toLowerCase().includes(q));
  const counts = useMemo(() => {
    const c: Record<DistributionStatus, number> = { PLANNED: 0, ACTIVE: 0, DONE: 0 };
    for (const d of distributions) c[asDistributionStatus(d.status)]++;
    return c;
  }, [distributions]);
  const open = distributions.filter((d) => asDistributionStatus(d.status) !== "DONE");
  const overdue = open.filter((d) => dueState(d, today).tone === "overdue").length;
  const dueSoon = open.filter((d) => ["today", "soon"].includes(dueState(d, today).tone)).length;

  async function setStatus(d: DistributionRow, status: DistributionStatus) {
    if (status === d.status) return;
    setBusyId(d.id);
    setMessage(null);
    try {
      await api(`/api/distributions/${d.id}`, { method: "PATCH", body: { status, version: d.version } });
      setMessage({ tone: "success", text: `„${d.name}“: ${DISTRIBUTION_STATUS_LABELS[status]}.` });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof ApiClientError ? e.message : "Speichern fehlgeschlagen." });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const selected = dialog && dialog.kind !== "new" ? distributions.find((d) => d.id === dialog.id) : undefined;
  const viewHref = (v: "list" | "timeline") => (v === "timeline" ? "/verteilerbau?ansicht=zeitstrahl" : "/verteilerbau");

  return (
    <div className="space-y-3">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {/* Kopfzeile: Ansicht, Kennzahlen, Neu */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-line bg-white" role="tablist" aria-label="Ansicht">
          {(
            [
              ["list", "📋 Als Nächstes"],
              ["timeline", "📊 Zeitstrahl"],
            ] as const
          ).map(([v, label]) => (
            <Link key={v} href={viewHref(v)} role="tab" aria-selected={view === v} className={`flex min-h-11 items-center px-3 font-semibold ${view === v ? "bg-brand-700 text-white" : "hover:bg-slate-50"}`}>
              {label}
            </Link>
          ))}
        </div>
        {overdue > 0 && <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-bold text-white">🚩 {overdue} überfällig</span>}
        {dueSoon > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">🚩 {dueSoon} in den nächsten 5 Tagen fällig</span>}
        {canEdit && (
          <Button className="ml-auto" onClick={() => setDialog({ kind: "new" })}>
            + Neue Verteilung
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-sm ring-1 ring-line md:p-3">
        {view === "timeline" && <GanttNav basePath="/verteilerbau" extra={{ ansicht: "zeitstrahl" }} from={from} to={to} months={months} today={today} />}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name, Projekt-Nr., Baustelle"
          aria-label="Verteilungen suchen"
          className={`min-h-11 w-full min-w-0 rounded-lg border border-line px-3 sm:w-72 ${view === "timeline" ? "lg:ml-auto" : ""}`}
        />
        <div className={`flex flex-wrap items-center gap-2 ${view === "timeline" ? "w-full" : ""}`}>
          <StatusChips labels={DISTRIBUTION_STATUS_LABELS} counts={counts} shown={shown} onToggle={(st) => setShown((v) => ({ ...v, [st]: !v[st] }))} />
        </div>
      </div>

      {view === "list" ? (
        <DistributionList
          items={distributions.filter((d) => shown[asDistributionStatus(d.status)] && matches(d))}
          today={today}
          canEdit={canEdit}
          busyId={busyId}
          onStatus={setStatus}
          onOpen={(d) => setDialog({ kind: canEdit ? "edit" : "view", id: d.id })}
          emptyAll={distributions.length === 0}
        />
      ) : (
        <>
          <GanttChart
            items={distributions
              .filter((d) => shown[asDistributionStatus(d.status)] && matches(d) && inRange(d, from, to))
              .sort((a, b) => ((a.startDate ?? a.dueDate ?? "") < (b.startDate ?? b.dueDate ?? "") ? -1 : 1))
              .map((d): GanttItem => {
                const due = dueState(d, today);
                return {
                  id: d.id,
                  name: d.name,
                  color: d.site?.color ?? DEFAULT_COLOR,
                  status: asDistributionStatus(d.status),
                  startDate: d.startDate,
                  endDate: d.endDate,
                  subtitle: `${DISTRIBUTION_STATUS_LABELS[asDistributionStatus(d.status)]}${d.orderNumber ? ` · ${d.orderNumber}` : ""}${d.dueDate ? ` · 🚩 ${formatDate(d.dueDate).slice(0, 6)}` : ""}`,
                  hint: endsAfterDue(d) && due.tone !== "done" ? "Geplantes Bauende liegt nach dem Fixtermin." : due.tone === "overdue" ? `Fixtermin ${due.text}.` : null,
                  dueDate: d.dueDate,
                  dueOverdue: due.tone === "overdue",
                };
              })}
            from={from}
            to={to}
            months={months}
            today={today}
            labelHeader="Verteilung"
            onSelect={(id) => setDialog({ kind: canEdit ? "edit" : "view", id })}
            empty={distributions.length === 0 ? "Noch keine Verteilungen angelegt." : "Keine Verteilungen in diesem Zeitraum bzw. für diese Filter."}
          />
          <p className="text-xs text-muted">Balken = Bauzeitraum, 🚩 = Fixtermin (bis wann die Verteilung raus muss). Antippen öffnet die Details.</p>
        </>
      )}

      {dialog?.kind === "new" && <DistributionForm sites={sites} onClose={() => setDialog(null)} onSaved={(text) => (setMessage({ tone: "success", text }), setDialog(null), router.refresh())} />}
      {dialog?.kind === "edit" && selected && (
        <DistributionForm key={selected.id + selected.version} item={selected} sites={sites} onClose={() => setDialog(null)} onSaved={(text) => (setMessage({ tone: "success", text }), setDialog(null), router.refresh())} />
      )}
      {dialog?.kind === "view" && selected && (
        <Dialog open onClose={() => setDialog(null)} title={selected.name}>
          <DistributionDetails d={selected} today={today} />
          <div className="mt-4">
            <StatusButtons
              status={asDistributionStatus(selected.status)}
              busy={busyId === selected.id}
              onChange={async (st) => {
                await setStatus(selected, st);
                setDialog(null);
              }}
            />
          </div>
        </Dialog>
      )}
    </div>
  );
}

function inRange(d: DistributionRow, from: string, to: string): boolean {
  const start = d.startDate ?? d.endDate ?? d.dueDate;
  if (!start) return false;
  const end = d.endDate ?? (d.startDate ? "9999-12-31" : (d.dueDate ?? start));
  const last = d.dueDate && d.dueDate > end ? d.dueDate : end;
  return start <= to && last >= from;
}

function DistributionList({
  items,
  today,
  canEdit,
  busyId,
  onStatus,
  onOpen,
  emptyAll,
}: {
  items: DistributionRow[];
  today: string;
  canEdit: boolean;
  busyId: string | null;
  onStatus: (d: DistributionRow, s: DistributionStatus) => void;
  onOpen: (d: DistributionRow) => void;
  emptyAll: boolean;
}) {
  const groups: { key: DistributionStatus; title: string; rows: DistributionRow[] }[] = [
    { key: "ACTIVE", title: "In Arbeit", rows: items.filter((d) => d.status === "ACTIVE").sort((a, b) => (nextKey(a) < nextKey(b) ? -1 : 1)) },
    { key: "PLANNED", title: "Als Nächstes geplant", rows: items.filter((d) => d.status === "PLANNED").sort((a, b) => (nextKey(a) < nextKey(b) ? -1 : 1)) },
    { key: "DONE", title: "Erledigt (letzte 90 Tage)", rows: items.filter((d) => d.status === "DONE").sort((a, b) => ((a.doneAt ?? "") > (b.doneAt ?? "") ? -1 : 1)) },
  ];
  if (items.length === 0) {
    return (
      <div className="rounded-xl border-2 border-dashed border-line bg-white p-8 text-center text-muted">
        {emptyAll ? (canEdit ? "Noch keine Verteilungen – über „+ Neue Verteilung“ anlegen." : "Noch keine Verteilungen geplant.") : "Keine Verteilungen für diese Filter."}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {groups
        .filter((g) => g.rows.length > 0)
        .map((g) => (
          <section key={g.key}>
            <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
              <span className={`size-3 rounded-full ${STATUS_STYLE[g.key].dot}`} aria-hidden />
              {g.title} <span className="text-base font-normal text-muted">({g.rows.length})</span>
            </h2>
            <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {g.rows.map((d) => (
                <li key={d.id}>
                  <DistributionCard d={d} today={today} canEdit={canEdit} busy={busyId === d.id} onStatus={(s) => onStatus(d, s)} onOpen={() => onOpen(d)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

function DistributionCard({
  d,
  today,
  canEdit,
  busy,
  onStatus,
  onOpen,
}: {
  d: DistributionRow;
  today: string;
  canEdit: boolean;
  busy: boolean;
  onStatus: (s: DistributionStatus) => void;
  onOpen: () => void;
}) {
  const status = asDistributionStatus(d.status);
  const due = dueState(d, today);
  const late = endsAfterDue(d) && status !== "DONE";
  return (
    <div className={`flex h-full flex-col gap-2 rounded-xl border-l-4 bg-white p-3 shadow-sm ring-1 ring-line ${status === "DONE" ? "opacity-75" : ""}`} style={{ borderLeftColor: d.site?.color ?? DEFAULT_COLOR }}>
      <button type="button" onClick={onOpen} className="flex items-start gap-2 text-left" title={canEdit ? "Bearbeiten" : "Details"}>
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight font-bold">{d.name}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-2 text-sm text-muted">
            {d.orderNumber && <span className="font-mono">Nr. {d.orderNumber}</span>}
            {d.site && <span>🏗️ {d.site.name}</span>}
          </span>
        </span>
        {canEdit && <span className="shrink-0 rounded-lg border border-line px-2 py-1 text-sm">✏️</span>}
      </button>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>🔧 {periodText(d)}</span>
        {d.dueDate && (
          <span className={`rounded-full px-2 py-0.5 font-semibold ${DUE_TONE[due.tone]}`}>
            🚩 bis {formatDate(d.dueDate)}
            {due.tone !== "done" && ` · ${due.text}`}
          </span>
        )}
      </div>
      {late && <p className="rounded-lg bg-amber-50 px-2 py-1 text-sm text-amber-900">⚠️ Geplantes Bauende ({formatDate(d.endDate)}) liegt nach dem Fixtermin.</p>}
      {d.note && <p className="line-clamp-2 text-sm whitespace-pre-line text-muted italic">{d.note}</p>}
      <div className="mt-auto pt-1">
        <StatusButtons status={status} busy={busy} onChange={onStatus} />
      </div>
    </div>
  );
}

function StatusButtons({ status, busy, onChange }: { status: DistributionStatus; busy: boolean; onChange: (s: DistributionStatus) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Status">
      {DISTRIBUTION_STATUSES.map((st) => (
        <button
          key={st}
          type="button"
          disabled={busy}
          aria-pressed={st === status}
          onClick={() => onChange(st)}
          className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold ring-1 disabled:opacity-60 ${st === status ? `${STATUS_STYLE[st].chip} ring-2` : "bg-white ring-line hover:bg-slate-50"}`}
        >
          <span className={`size-2.5 shrink-0 rounded-full ${STATUS_STYLE[st].dot}`} aria-hidden />
          {DISTRIBUTION_STATUS_LABELS[st]}
        </button>
      ))}
    </div>
  );
}

function DistributionDetails({ d, today }: { d: DistributionRow; today: string }) {
  const due = dueState(d, today);
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1 text-sm">
        {d.orderNumber && (
          <>
            <dt className="text-muted">Projekt-Nr.</dt>
            <dd className="font-mono">{d.orderNumber}</dd>
          </>
        )}
        <dt className="text-muted">Bauzeitraum</dt>
        <dd className="font-semibold">🔧 {periodText(d)}</dd>
        <dt className="text-muted">Fixtermin</dt>
        <dd>
          {d.dueDate ? (
            <span className={`rounded-full px-2 py-0.5 font-semibold ${DUE_TONE[due.tone]}`}>
              🚩 {formatDate(d.dueDate)}
              {due.tone !== "done" && ` · ${due.text}`}
            </span>
          ) : (
            "–"
          )}
        </dd>
        {d.site && (
          <>
            <dt className="text-muted">Baustelle</dt>
            <dd>🏗️ {d.site.name}</dd>
          </>
        )}
        {d.doneAt && (
          <>
            <dt className="text-muted">Erledigt am</dt>
            <dd>{formatDate(d.doneAt.slice(0, 10))}</dd>
          </>
        )}
      </dl>
      {endsAfterDue(d) && d.status !== "DONE" && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">⚠️ Geplantes Bauende liegt nach dem Fixtermin.</p>}
      {d.note && <p className="rounded-lg bg-slate-50 p-2 text-sm whitespace-pre-line italic">{d.note}</p>}
    </div>
  );
}

function DistributionForm({ item, sites, onClose, onSaved }: { item?: DistributionRow; sites: SiteOption[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState(item?.startDate ?? "");
  const [end, setEnd] = useState(item?.endDate ?? "");
  const [due, setDue] = useState(item?.dueDate ?? "");
  // Baustelle des Eintrags auch dann anbieten, wenn sie inzwischen abgeschlossen ist
  const siteOptions = item?.site && !sites.some((s) => s.id === item.site!.id) ? [...sites, { id: item.site.id, name: item.site.name }] : sites;
  const late = !!due && !!end && end > due;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      name: f.get("name"),
      orderNumber: f.get("orderNumber") || null,
      siteId: f.get("siteId") || null,
      startDate: start || null,
      endDate: end || null,
      dueDate: due || null,
      status: f.get("status"),
      note: f.get("note") || null,
    };
    setBusy(true);
    setError(null);
    try {
      if (item) {
        await api(`/api/distributions/${item.id}`, { method: "PATCH", body: { ...body, version: item.version } });
        onSaved(`Verteilung „${body.name}“ gespeichert.`);
      } else {
        await api("/api/distributions", { body });
        onSaved(`Verteilung „${body.name}“ angelegt.`);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!item || !confirm(`Verteilung „${item.name}“ wirklich löschen?`)) return;
    setBusy(true);
    try {
      await api(`/api/distributions/${item.id}`, { method: "DELETE", body: { version: item.version } });
      onSaved(`Verteilung „${item.name}“ gelöscht.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Löschen fehlgeschlagen.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={item ? "Verteilung bearbeiten" : "Neue Verteilung"}>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Name">
          <Input name="name" defaultValue={item?.name} required maxLength={100} placeholder="z. B. UV EG Haus 3" autoFocus={!item} />
        </Field>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          <Field label="Projekt-Nr. (optional)">
            <Input name="orderNumber" defaultValue={item?.orderNumber ?? ""} maxLength={50} className="font-mono" />
          </Field>
          <Field label="Baustelle (optional)">
            <Select name="siteId" defaultValue={item?.siteId ?? ""}>
              <option value="">– keine –</option>
              {siteOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <fieldset className="rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-semibold">🔧 Bauzeitraum im Verteilerbau</legend>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field label="von">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="bis">
              <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
        </fieldset>
        <fieldset className="rounded-lg border-2 border-red-200 bg-red-50/40 p-3">
          <legend className="px-1 text-sm font-semibold">🚩 Fixtermin – muss raus bis</legend>
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Fixtermin" />
          {late && <p className="mt-2 text-sm text-amber-900">⚠️ Das Bauende liegt nach dem Fixtermin.</p>}
          {!end && due && (
            <button type="button" className="mt-2 text-sm text-brand-700 underline" onClick={() => setEnd(due)}>
              Bauende auf den Fixtermin setzen
            </button>
          )}
        </fieldset>
        <Field label="Status">
          <Select name="status" defaultValue={item?.status ?? "PLANNED"}>
            {DISTRIBUTION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {DISTRIBUTION_STATUS_LABELS[st]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notiz (optional)">
          <textarea name="note" defaultValue={item?.note ?? ""} maxLength={1000} rows={3} className="block w-full rounded-lg border border-line bg-white px-3 py-2 text-base" />
        </Field>
        <div className="flex flex-wrap justify-between gap-2">
          {item ? (
            <Button type="button" variant="secondary" onClick={onDelete} disabled={busy} className="text-red-700">
              🗑 Löschen
            </Button>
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
