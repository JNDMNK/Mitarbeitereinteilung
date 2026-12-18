"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { GanttChart, GanttNav, STATUS_STYLE, StatusChips, type GanttItem, type MonthsOption } from "@/components/gantt";
import { Dialog } from "@/components/ui/dialog";
import { api, ApiClientError } from "@/lib/api-client";
import { SITE_STATUS_LABELS, SITE_STATUSES, type SiteStatus } from "@/lib/constants";
import { formatDate, formatRange, mapsUrl } from "@/lib/dates";
import type { TimelineSite } from "@/server/services/site-timeline";

export type { MonthsOption };

function asStatus(s: string): SiteStatus {
  return (SITE_STATUSES as readonly string[]).includes(s) ? (s as SiteStatus) : "PLANNED";
}

function periodText(s: TimelineSite): string {
  if (s.startDate && s.endDate) return formatRange(s.startDate, s.endDate);
  if (s.startDate) return `ab ${formatDate(s.startDate)} (offen)`;
  return `bis ${formatDate(s.endDate)}`;
}

/** Hinweis, wenn Status und Zeitraum nicht zusammenpassen */
function statusHint(s: TimelineSite, today: string): string | null {
  const status = asStatus(s.status);
  const started = (s.startDate ?? s.endDate)! <= today;
  const ended = !!s.endDate && s.endDate < today;
  if (status === "PLANNED" && ended) return "Zeitraum ist vorbei – Status steht noch auf „geplant“.";
  if (status === "PLANNED" && started) return "Zeitraum hat begonnen – Status steht noch auf „geplant“.";
  if (status === "ACTIVE" && ended) return "Geplantes Ende ist überschritten – noch aktiv?";
  if (status === "ACTIVE" && !started) return "Als „aktiv“ markiert, beginnt aber erst später.";
  return null;
}

type Manager = { id: string; name: string; color: string | null };

export function SiteTimeline({ sites, managers = [], from, to, months, today }: { sites: TimelineSite[]; managers?: Manager[]; from: string; to: string; months: MonthsOption; today: string }) {
  const [shown, setShown] = useState<Record<SiteStatus, boolean>>({ PLANNED: true, ACTIVE: true, DONE: true });
  const [query, setQuery] = useState("");
  const [showAdHoc, setShowAdHoc] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  /** gewählte Meister (leer = alle), "none" = ohne Meister */
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const menuRef = useRef<HTMLDetailsElement>(null);
  // Aufklappmenü: Klick daneben oder Esc schließt es
  useEffect(() => {
    const close = (t: EventTarget | null) => {
      const d = menuRef.current;
      if (d?.open && !(t instanceof Node && d.contains(t))) d.open = false;
    };
    const onPointer = (e: PointerEvent) => close(e.target);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close(null);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const managerName = new Map(managers.map((m) => [m.id, m.name]));
  // Legende: nur Meister, die im Bereich Baustellen haben
  const managerCounts = new Map<string, number>();
  for (const s of sites) managerCounts.set(s.managerId ?? "none", (managerCounts.get(s.managerId ?? "none") ?? 0) + 1);
  const legend = managers.filter((m) => managerCounts.has(m.id));

  const counts = useMemo(() => {
    const c: Record<SiteStatus, number> = { PLANNED: 0, ACTIVE: 0, DONE: 0 };
    for (const s of sites) c[asStatus(s.status)]++;
    return c;
  }, [sites]);
  const q = query.trim().toLowerCase();
  const items: GanttItem[] = sites
    .filter(
      (s) =>
        shown[asStatus(s.status)] &&
        (showAdHoc || !s.adHoc) &&
        (picked.length === 0 || picked.includes(s.managerId ?? "none")) &&
        (!q || [s.name, s.customer, s.address, s.orderNumber].some((v) => v?.toLowerCase().includes(q))),
    )
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      status: asStatus(s.status),
      startDate: s.startDate,
      endDate: s.endDate,
      subtitle: `${SITE_STATUS_LABELS[asStatus(s.status)]}${s.adHoc ? " · frei" : ""}${s.managerId && managerName.get(s.managerId) ? ` · 👷 ${managerName.get(s.managerId)}` : ""} · ${periodText(s)}`,
      hint: statusHint(s, today),
      dots: s.plannedDays,
    }));
  const site = selected ? sites.find((s) => s.id === selected) : undefined;

  return (
    <div className="space-y-3">
      {/* Steuerleiste */}
      <div className="relative flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-sm ring-1 ring-line md:p-3">
        <GanttNav basePath="/bauzeiten" from={from} to={to} months={months} today={today} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name, Kunde, Projekt-Nr."
          aria-label="Baustellen suchen"
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 sm:w-64 lg:ml-auto"
        />
        <div className="flex w-full flex-wrap items-center gap-2">
          <StatusChips labels={SITE_STATUS_LABELS} counts={counts} shown={shown} onToggle={(st) => setShown((v) => ({ ...v, [st]: !v[st] }))} />
          <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-sm">
            <input type="checkbox" className="size-5 accent-brand-600" checked={showAdHoc} onChange={(e) => setShowAdHoc(e.target.checked)} />
            freie Einträge
          </label>
          {legend.length > 0 && (
            <details ref={menuRef} className="sm:relative">
              <summary
                className={`flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${picked.length ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line bg-white hover:bg-slate-50"}`}
                aria-label="Nach Meister filtern"
              >
                👷 {picked.length === 0 ? "alle Meister" : picked.length === 1 ? (picked[0] === "none" ? "ohne Meister" : managerName.get(picked[0])) : `${picked.length} Meister`} ▾
              </summary>
              <div className="absolute inset-x-2 top-full z-40 mt-1 max-h-[60dvh] overflow-y-auto rounded-xl bg-white p-2 shadow-xl ring-1 ring-line sm:inset-x-auto sm:top-auto sm:left-0 sm:w-72">
                <p className="px-2 pb-1 text-xs text-muted">Mehrere anhaken: zeigt die Baustellen aller gewählten Meister.</p>
                {[...legend, ...(managerCounts.has("none") ? [{ id: "none", name: "ohne Meister", color: null }] : [])].map((m) => (
                  <label key={m.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-slate-50">
                    <input type="checkbox" className="size-5 accent-brand-600" checked={picked.includes(m.id)} onChange={() => toggle(m.id)} />
                    <span
                      className={`size-4 shrink-0 rounded-full ring-1 ring-black/10 ${m.color ? "" : "bg-[repeating-linear-gradient(45deg,#e2e8f0_0_3px,#fff_3px_6px)]"}`}
                      style={m.color ? { backgroundColor: m.color } : undefined}
                      aria-hidden
                    />
                    <span className={`flex-1 ${m.id === "none" ? "text-muted italic" : ""}`}>{m.name}</span>
                    <span className="text-xs text-muted">{managerCounts.get(m.id)}</span>
                  </label>
                ))}
                {picked.length > 0 && (
                  <button type="button" onClick={() => setPicked([])} className="mt-1 min-h-10 w-full rounded-lg border border-line text-sm font-semibold hover:bg-slate-50">
                    Alle Meister zeigen
                  </button>
                )}
              </div>
            </details>
          )}
          <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted md:flex">
            <span className="inline-block size-2 rounded-full bg-ink" aria-hidden /> eingeteilt
            <span className="ml-2 inline-block h-3 w-0.5 bg-brand-600" aria-hidden /> heute
          </span>
        </div>
        {legend.length > 0 && (
          <div className="flex w-full flex-wrap items-center gap-1.5 text-sm" aria-label="Meister-Farben">
            <span className="text-xs text-muted">Meister:</span>
            {legend.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={picked.includes(m.id)}
                onClick={() => toggle(m.id)}
                className={`flex min-h-9 items-center gap-1.5 rounded-full px-2.5 ring-1 ${picked.includes(m.id) ? "bg-slate-100 font-semibold ring-ink" : "bg-white ring-line hover:bg-slate-50"}`}
              >
                <span className="size-3 rounded-full ring-1 ring-black/10" style={{ backgroundColor: m.color ?? "#cbd5e1" }} aria-hidden />
                {m.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <GanttChart
        items={items}
        from={from}
        to={to}
        months={months}
        today={today}
        labelHeader="Baustelle"
        onSelect={setSelected}
        empty={
          <>
            {sites.length === 0 ? "Keine Baustellen mit Zeitraum in diesem Bereich." : "Keine Baustellen für diese Filter."}
            <span className="mt-1 block text-sm">Einen Zeitraum trägst du unter Stammdaten → Baustellen oder in der Planung über ✏️ an der Baustelle ein.</span>
          </>
        }
      />
      <p className="text-xs text-muted">Nur Baustellen mit hinterlegtem Zeitraum. Offenes Ende läuft bis zum rechten Rand aus. Antippen zeigt Details und den Status zum Ändern.</p>

      {site && <SiteDetail key={site.id} site={site} managerLabel={site.managerId ? (managerName.get(site.managerId) ?? null) : null} today={today} from={from} to={to} onClose={() => setSelected(null)} />}
    </div>
  );
}

function SiteDetail({ site, managerLabel, today, from, to, onClose }: { site: TimelineSite; managerLabel: string | null; today: string; from: string; to: string; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = asStatus(site.status);
  const hint = statusHint(site, today);
  const start = site.startDate ?? site.endDate!;
  const running = start <= today && (!site.endDate || site.endDate >= today);
  const nextPlanned = site.plannedDays.find((d) => d >= today);
  const planDate = running ? today : (nextPlanned ?? start);

  async function setStatus(next: SiteStatus) {
    if (next === status) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/sites/${site.id}`, { method: "PATCH", body: { status: next, version: site.version } });
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Speichern fehlgeschlagen.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={site.name}>
      <div className="space-y-3">
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Zeitraum</dt>
          <dd className="font-semibold">📅 {periodText(site)}</dd>
          {managerLabel && (
            <>
              <dt className="text-muted">Meister</dt>
              <dd className="font-semibold">👷 {managerLabel}</dd>
            </>
          )}
          {site.customer && (
            <>
              <dt className="text-muted">Kunde</dt>
              <dd>{site.customer}</dd>
            </>
          )}
          {site.orderNumber && (
            <>
              <dt className="text-muted">Projekt-Nr.</dt>
              <dd className="font-mono">{site.orderNumber}</dd>
            </>
          )}
          {site.address && (
            <>
              <dt className="text-muted">Adresse</dt>
              <dd>
                <a href={mapsUrl(site.address)} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                  📍 {site.address}
                </a>
              </dd>
            </>
          )}
          <dt className="text-muted">Eingeteilt</dt>
          <dd>
            {site.plannedDays.length > 0
              ? `${site.plannedDays.length} Tag(e) im angezeigten Bereich (${formatRange(site.plannedDays[0], site.plannedDays[site.plannedDays.length - 1])})`
              : `im Bereich ${formatRange(from, to)} noch nicht eingeteilt`}
          </dd>
          {site.adHoc && (
            <>
              <dt className="text-muted">Art</dt>
              <dd>freier Eintrag aus der Planung</dd>
            </>
          )}
        </dl>
        {site.note && <p className="rounded-lg bg-slate-50 p-2 text-sm whitespace-pre-line italic">{site.note}</p>}
        {hint && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">⚠️ {hint}</p>}

        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Status</legend>
          <div className="grid grid-cols-3 gap-2">
            {SITE_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                disabled={busy}
                aria-pressed={st === status}
                onClick={() => setStatus(st)}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold ring-1 ${st === status ? `${STATUS_STYLE[st].chip} ring-2` : "bg-white ring-line hover:bg-slate-50"}`}
              >
                <span className={`size-2.5 rounded-full ${STATUS_STYLE[st].dot}`} aria-hidden />
                {SITE_STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        </fieldset>
        {error && <p className="text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap gap-2 pt-1">
          <Link href={`/planung?datum=${planDate}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-brand-700 px-3 font-semibold text-white hover:bg-brand-800">
            📅 In der Planung ({formatDate(planDate).slice(0, 6)})
          </Link>
          <Link href={`/stammdaten/baustellen?bearbeiten=${site.id}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-3 font-semibold hover:bg-slate-50">
            ✏️ Bearbeiten
          </Link>
        </div>
      </div>
    </Dialog>
  );
}
