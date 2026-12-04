"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Dialog } from "@/components/ui/dialog";
import { api, ApiClientError } from "@/lib/api-client";
import { SITE_STATUS_LABELS, SITE_STATUSES, type SiteStatus } from "@/lib/constants";
import { addMonths, diffDays, formatDate, formatMonth, formatRange, isoWeek, mapsUrl, weekday } from "@/lib/dates";
import { holidayName } from "@/lib/holidays";
import type { TimelineSite } from "@/server/services/site-timeline";

export type MonthsOption = 1 | 3 | 6 | 12;

const STATUS_STYLE: Record<SiteStatus, { bar: string; chip: string; dot: string }> = {
  PLANNED: { bar: "bg-amber-100 border-amber-500 text-amber-950", chip: "bg-amber-100 text-amber-900 ring-amber-400", dot: "bg-amber-500" },
  ACTIVE: { bar: "bg-green-100 border-green-600 text-green-950", chip: "bg-green-100 text-green-900 ring-green-500", dot: "bg-green-600" },
  DONE: { bar: "bg-slate-100 border-slate-400 text-slate-600", chip: "bg-slate-200 text-slate-700 ring-slate-400", dot: "bg-slate-500" },
};
/** Mindestbreite eines Tages; breitere Bildschirme werden voll ausgenutzt */
const MIN_DAY_W: Record<MonthsOption, number> = { 1: 26, 3: 10, 6: 5, 12: 2.5 };
const ROW_H = 52;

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

export function SiteTimeline({ sites, from, to, months, today }: { sites: TimelineSite[]; from: string; to: string; months: MonthsOption; today: string }) {
  const router = useRouter();
  const [shown, setShown] = useState<Record<SiteStatus, boolean>>({ PLANNED: true, ACTIVE: true, DONE: true });
  const [query, setQuery] = useState("");
  const [showAdHoc, setShowAdHoc] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  // verfügbare Breite messen -> Tagesbreite
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const labelW = width && width < 640 ? 136 : 232;
  const dayCount = diffDays(from, to) + 1;
  const dayW = Math.max(MIN_DAY_W[months], width ? (width - labelW - 2) / dayCount : 0);
  const trackW = dayCount * dayW;
  const x = (iso: string) => diffDays(from, iso) * dayW;

  const days = useMemo(() => Array.from({ length: dayCount }, (_, i) => addDaysLocal(from, i)), [from, dayCount]);
  const monthSegs = useMemo(() => segments(days, (d) => d.slice(0, 7)), [days]);
  const weekSegs = useMemo(() => segments(days, (d) => String(isoWeek(d))), [days]);

  const counts = useMemo(() => {
    const c: Record<SiteStatus, number> = { PLANNED: 0, ACTIVE: 0, DONE: 0 };
    for (const s of sites) c[asStatus(s.status)]++;
    return c;
  }, [sites]);
  const q = query.trim().toLowerCase();
  const rows = sites.filter(
    (s) =>
      shown[asStatus(s.status)] &&
      (showAdHoc || !s.adHoc) &&
      (!q || [s.name, s.customer, s.address, s.orderNumber].some((v) => v?.toLowerCase().includes(q))),
  );

  function nav(nextFrom: string | null, nextMonths: MonthsOption = months) {
    const p = new URLSearchParams();
    if (nextFrom) p.set("von", nextFrom.slice(0, 7));
    if (nextMonths !== 3) p.set("monate", String(nextMonths));
    router.push(`/bauzeiten${p.size ? `?${p}` : ""}`);
  }
  const step = months >= 6 ? 3 : 1;

  // Wochenenden als Hintergrund-Streifen (Sa+So), ab dem ersten Samstag im Bereich
  const firstSat = (6 - weekday(from) + 7) % 7;
  const weekendBg: CSSProperties =
    dayW >= 4
      ? {
          backgroundImage: `repeating-linear-gradient(to right, rgb(241 245 249) 0 ${2 * dayW}px, transparent ${2 * dayW}px ${7 * dayW}px)`,
          backgroundPosition: `${firstSat * dayW}px 0`,
        }
      : {};
  const showToday = today >= from && today <= to;
  // bei schmalem Bildschirm zum heutigen Tag scrollen (einmal je Bereich)
  const scrolledFor = useRef("");
  useEffect(() => {
    const el = wrapRef.current;
    const key = `${from}-${months}`;
    if (!el || !width || scrolledFor.current === key) return;
    scrolledFor.current = key;
    el.scrollLeft = showToday ? Math.max(0, x(today) - (width - labelW) / 4) : 0;
  });
  const site = selected ? sites.find((s) => s.id === selected) : undefined;

  return (
    <div className="space-y-3">
      {/* Steuerleiste */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-sm ring-1 ring-line md:p-3">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Zurück" onClick={() => nav(addMonths(from, -step))} className="min-h-11 min-w-11 rounded-lg border border-line font-semibold hover:bg-slate-50">
            ◀
          </button>
          <button type="button" onClick={() => nav(null)} className="min-h-11 rounded-lg border border-line px-3 font-semibold hover:bg-slate-50">
            Heute
          </button>
          <button type="button" aria-label="Vor" onClick={() => nav(addMonths(from, step))} className="min-h-11 min-w-11 rounded-lg border border-line font-semibold hover:bg-slate-50">
            ▶
          </button>
        </div>
        <span className="font-semibold whitespace-nowrap">
          {formatMonth(from)}
          {months > 1 && ` – ${formatMonth(to)}`}
        </span>
        <div className="flex overflow-hidden rounded-lg border border-line" role="group" aria-label="Zeitraum">
          {([1, 3, 6, 12] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => nav(today >= from && today <= to ? null : from, m)}
              aria-pressed={m === months}
              className={`min-h-11 px-3 font-semibold ${m === months ? "bg-brand-700 text-white" : "hover:bg-slate-50"}`}
            >
              {m === 12 ? "1 Jahr" : `${m} Mon.`}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name, Kunde, Projekt-Nr."
          aria-label="Baustellen suchen"
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 sm:w-64 lg:ml-auto"
        />
        <div className="flex w-full flex-wrap items-center gap-2">
          {SITE_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={shown[st]}
              onClick={() => setShown((v) => ({ ...v, [st]: !v[st] }))}
              className={`flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ring-1 ${shown[st] ? STATUS_STYLE[st].chip : "bg-white text-muted ring-line line-through"}`}
            >
              <span className={`size-2.5 rounded-full ${STATUS_STYLE[st].dot}`} aria-hidden />
              {SITE_STATUS_LABELS[st]} ({counts[st]})
            </button>
          ))}
          <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-sm">
            <input type="checkbox" className="size-5 accent-brand-600" checked={showAdHoc} onChange={(e) => setShowAdHoc(e.target.checked)} />
            freie Einträge
          </label>
          <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted md:flex">
            <span className="inline-block size-2 rounded-full bg-ink" aria-hidden /> eingeteilt
            <span className="ml-2 inline-block h-3 w-0.5 bg-brand-600" aria-hidden /> heute
          </span>
        </div>
      </div>

      {/* Zeitstrahl */}
      <div ref={wrapRef} className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-line">
        {width > 0 && (
          <div className="relative" style={{ width: labelW + trackW }}>
            {/* Kopf: Monate, KW, Tage */}
            <div className="sticky top-0 z-20 border-b border-line bg-white">
              <HeaderRow labelW={labelW} label="Baustelle">
                {monthSegs.map((s) => (
                  <div key={s.key} className="absolute top-0 h-full truncate border-l border-line px-1.5 text-sm leading-7 font-bold" style={{ left: x(s.first), width: s.len * dayW }}>
                    {s.len * dayW > 115 ? formatMonth(s.first) : s.len * dayW > 52 ? `${formatMonth(s.first).slice(0, 3)} ${s.first.slice(2, 4)}` : formatMonth(s.first).slice(0, 1)}
                  </div>
                ))}
              </HeaderRow>
              {dayW * 7 >= 26 && (
                <HeaderRow labelW={labelW} small>
                  {weekSegs.map((s) => (
                    <div key={s.first} className="absolute top-0 h-full truncate border-l border-slate-200 px-1 text-xs leading-6 text-muted" style={{ left: x(s.first), width: s.len * dayW }}>
                      {s.len * dayW >= 46 ? `KW ${s.key}` : s.len * dayW >= 20 ? s.key : ""}
                    </div>
                  ))}
                </HeaderRow>
              )}
              {dayW >= 18 && (
                <HeaderRow labelW={labelW} small>
                  {days.map((d) => {
                    const off = weekday(d) === 0 || weekday(d) === 6 || holidayName(d);
                    return (
                      <div
                        key={d}
                        title={holidayName(d) ?? undefined}
                        className={`absolute top-0 h-full text-center text-xs leading-6 ${d === today ? "rounded bg-brand-700 font-bold text-white" : off ? "text-red-700" : "text-muted"}`}
                        style={{ left: x(d), width: dayW }}
                      >
                        {Number(d.slice(8))}
                      </div>
                    );
                  })}
                </HeaderRow>
              )}
            </div>

            {/* Zeilen */}
            <div className="relative">
              {/* Monatsgrenzen und Heute-Linie über alle Zeilen */}
              <div className="pointer-events-none absolute inset-y-0" style={{ left: labelW, width: trackW }} aria-hidden>
                {monthSegs.slice(1).map((s) => (
                  <div key={s.key} className="absolute inset-y-0 w-px bg-line" style={{ left: x(s.first) }} />
                ))}
                {showToday && <div className="absolute inset-y-0 z-[5] w-0.5 bg-brand-600" style={{ left: x(today) + dayW / 2 - 1 }} />}
              </div>

              {rows.length === 0 && (
                <div className="sticky left-0 p-6 text-center text-muted" style={{ width: Math.min(width, labelW + trackW) }}>
                  {sites.length === 0 ? "Keine Baustellen mit Zeitraum in diesem Bereich." : "Keine Baustellen für diese Filter."}
                  <span className="mt-1 block text-sm">Einen Zeitraum trägst du unter Stammdaten → Baustellen oder in der Planung über ✏️ an der Baustelle ein.</span>
                </div>
              )}

              {rows.map((s) => {
                const status = asStatus(s.status);
                const start = s.startDate ?? s.endDate!;
                const end = s.endDate ?? (s.startDate! > to ? s.startDate! : to);
                const visStart = start < from ? from : start;
                const visEnd = end > to ? to : end;
                const left = x(visStart);
                const w = Math.max((diffDays(visStart, visEnd) + 1) * dayW, 6);
                const clippedL = start < from;
                const clippedR = end > to || !s.endDate;
                const hint = statusHint(s, today);
                const inside = w >= 90;
                return (
                  <div key={s.id} className="flex border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60" style={{ height: ROW_H }}>
                    <button
                      type="button"
                      onClick={() => setSelected(s.id)}
                      className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-line bg-white px-2 text-left hover:bg-slate-50"
                      style={{ width: labelW }}
                    >
                      <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                        <span className="truncate">{s.name}</span>
                        {hint && (
                          <span title={hint} className="shrink-0">
                            ⚠️
                          </span>
                        )}
                      </span>
                      <span className="truncate text-xs text-muted">
                        {SITE_STATUS_LABELS[status]}
                        {s.adHoc && " · frei"} · {periodText(s)}
                      </span>
                    </button>
                    <div className="relative shrink-0" style={{ width: trackW, ...weekendBg }}>
                      <button
                        type="button"
                        onClick={() => setSelected(s.id)}
                        title={`${s.name} · ${periodText(s)} · ${SITE_STATUS_LABELS[status]}`}
                        className={`absolute top-2 flex h-7 items-center overflow-hidden border border-l-4 text-xs font-semibold whitespace-nowrap shadow-sm ${STATUS_STYLE[status].bar} ${clippedL ? "rounded-l-none" : "rounded-l-md"} ${clippedR ? "rounded-r-none" : "rounded-r-md"}`}
                        style={{
                          left,
                          width: w,
                          borderLeftColor: s.color,
                          ...(!s.endDate ? { maskImage: "linear-gradient(to right, black calc(100% - 40px), rgb(0 0 0 / 0.35))" } : {}),
                        }}
                      >
                        {inside && (
                          <span className="truncate px-1.5">
                            {clippedL && "◂ "}
                            {s.name}
                          </span>
                        )}
                      </button>
                      {!inside && (
                        <span className="pointer-events-none absolute top-2 truncate text-xs leading-7 text-muted" style={{ left: left + w + 4, maxWidth: Math.max(trackW - left - w - 6, 0) }}>
                          {s.name}
                        </span>
                      )}
                      {/* eingeteilte Tage */}
                      {s.plannedDays.map((d) => (
                        <span
                          key={d}
                          title={`eingeteilt am ${formatDate(d)}`}
                          className="pointer-events-none absolute bottom-1.5 h-1.5 rounded-full bg-ink"
                          style={{ left: x(d) + Math.max((dayW - 6) / 2, 0), width: Math.min(6, Math.max(dayW, 2)) }}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-muted">Nur Baustellen mit hinterlegtem Zeitraum. Offenes Ende läuft bis zum rechten Rand aus. Antippen zeigt Details und den Status zum Ändern.</p>

      {site && <SiteDetail key={site.id} site={site} today={today} from={from} to={to} onClose={() => setSelected(null)} />}
    </div>
  );
}

function HeaderRow({ labelW, label, small, children }: { labelW: number; label?: string; small?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex" style={{ height: small ? 24 : 28 }}>
      <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-white px-2 text-xs leading-7 font-semibold text-muted uppercase" style={{ width: labelW }}>
        {label}
      </div>
      <div className="relative flex-1">{children}</div>
    </div>
  );
}

function SiteDetail({ site, today, from, to, onClose }: { site: TimelineSite; today: string; from: string; to: string; onClose: () => void }) {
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

function addDaysLocal(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Aufeinanderfolgende Tage mit gleichem Schlüssel (Monat, KW) zusammenfassen */
function segments(days: string[], key: (d: string) => string): { key: string; first: string; len: number }[] {
  const out: { key: string; first: string; len: number }[] = [];
  for (const d of days) {
    const k = key(d);
    const last = out[out.length - 1];
    if (last && last.key === k) last.len++;
    else out.push({ key: k, first: d, len: 1 });
  }
  return out;
}
