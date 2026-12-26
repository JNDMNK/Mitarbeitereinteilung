"use client";

// Zeitstrahl (Gantt) – gemeinsam für Bauzeitenplan und Verteilerbau

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { addMonths, diffDays, formatDate, formatMonth, isoWeek, weekday } from "@/lib/dates";
import { holidayName } from "@/lib/holidays";

import { MONTH_OPTIONS, type MonthsOption } from "@/lib/gantt-range";

export { MONTH_OPTIONS, type MonthsOption };
export type GanttStatus = "PLANNED" | "ACTIVE" | "DONE";

export const STATUS_STYLE: Record<GanttStatus, { bar: string; chip: string; dot: string }> = {
  PLANNED: { bar: "bg-amber-100 border-amber-500 text-amber-950", chip: "bg-amber-100 text-amber-900 ring-amber-400", dot: "bg-amber-500" },
  ACTIVE: { bar: "bg-green-100 border-green-600 text-green-950", chip: "bg-green-100 text-green-900 ring-green-500", dot: "bg-green-600" },
  DONE: { bar: "bg-slate-100 border-slate-400 text-slate-600", chip: "bg-slate-200 text-slate-700 ring-slate-400", dot: "bg-slate-500" },
};

export type GanttItem = {
  id: string;
  name: string;
  /** Farbstreifen links am Balken / Punkt vor dem Namen */
  color: string;
  status: GanttStatus;
  startDate: string | null;
  endDate: string | null;
  /** zweite Zeile in der Namensspalte */
  subtitle: string;
  hint?: string | null;
  /** markierte Tage unter dem Balken (z. B. eingeteilt) */
  dots?: string[];
  dotTitle?: string;
  /** Fixtermin: rote Markierung */
  dueDate?: string | null;
  dueOverdue?: boolean;
};

/** Mindestbreite eines Tages; breitere Bildschirme werden voll ausgenutzt */
const MIN_DAY_W: Record<MonthsOption, number> = { 1: 26, 3: 10, 6: 5, 12: 2.5 };
const ROW_H = 52;

/** ◀ Heute ▶ und Zeitraum-Umschalter; navigiert über die URL */
export function GanttNav({ basePath, from, to, months, today, extra }: { basePath: string; from: string; to: string; months: MonthsOption; today: string; extra?: Record<string, string> }) {
  const router = useRouter();
  function nav(nextFrom: string | null, nextMonths: MonthsOption = months) {
    const p = new URLSearchParams(extra);
    if (nextFrom) p.set("von", nextFrom.slice(0, 7));
    if (nextMonths !== 3) p.set("monate", String(nextMonths));
    router.push(`${basePath}${p.size ? `?${p}` : ""}`);
  }
  const step = months >= 6 ? 3 : 1;
  const inRange = today >= from && today <= to;
  return (
    <>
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
        {MONTH_OPTIONS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => nav(inRange ? null : from, m)}
            aria-pressed={m === months}
            className={`min-h-11 px-3 font-semibold ${m === months ? "bg-brand-700 text-white" : "hover:bg-slate-50"}`}
          >
            {m === 12 ? "1 Jahr" : `${m} Mon.`}
          </button>
        ))}
      </div>
    </>
  );
}

/** Status ein-/ausblenden */
export function StatusChips({
  labels,
  counts,
  shown,
  onToggle,
}: {
  labels: Record<GanttStatus, string>;
  counts: Record<GanttStatus, number>;
  shown: Record<GanttStatus, boolean>;
  onToggle: (s: GanttStatus) => void;
}) {
  return (
    <>
      {(Object.keys(labels) as GanttStatus[]).map((st) => (
        <button
          key={st}
          type="button"
          aria-pressed={shown[st]}
          onClick={() => onToggle(st)}
          className={`flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold ring-1 ${shown[st] ? STATUS_STYLE[st].chip : "bg-white text-muted ring-line line-through"}`}
        >
          <span className={`size-2.5 rounded-full ${STATUS_STYLE[st].dot}`} aria-hidden />
          {labels[st]} ({counts[st]})
        </button>
      ))}
    </>
  );
}

export function GanttChart({
  items,
  from,
  to,
  months,
  today,
  labelHeader,
  empty,
  onSelect,
}: {
  items: GanttItem[];
  from: string;
  to: string;
  months: MonthsOption;
  today: string;
  labelHeader: string;
  empty: ReactNode;
  onSelect: (id: string) => void;
}) {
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

  // Wochenenden als Hintergrund-Streifen (Sa+So), ab dem ersten Samstag im Bereich
  const firstSat = (6 - weekday(from) + 7) % 7;
  const weekendBg: CSSProperties =
    dayW >= 4
      ? {
          backgroundImage: `repeating-linear-gradient(to right, var(--color-slate-100) 0 ${2 * dayW}px, transparent ${2 * dayW}px ${7 * dayW}px)`,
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

  return (
    <div ref={wrapRef} className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-line">
      {width > 0 && (
        <div className="relative" style={{ width: labelW + trackW }}>
          {/* Kopf: Monate, KW, Tage */}
          <div className="sticky top-0 z-20 border-b border-line bg-white">
            <HeaderRow labelW={labelW} label={labelHeader}>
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

            {items.length === 0 && (
              <div className="sticky left-0 p-6 text-center text-muted" style={{ width: Math.min(width, labelW + trackW) }}>
                {empty}
              </div>
            )}

            {items.map((s) => {
              const start = s.startDate ?? s.endDate ?? s.dueDate!;
              const end = s.endDate ?? (s.startDate ? (s.startDate > to ? s.startDate : to) : start);
              const hasBar = !!(s.startDate || s.endDate);
              const visStart = start < from ? from : start;
              const visEnd = end > to ? to : end;
              const left = x(visStart);
              const w = Math.max((diffDays(visStart, visEnd) + 1) * dayW, 6);
              const clippedL = start < from;
              const clippedR = end > to || (!s.endDate && !!s.startDate);
              const inside = w >= 90;
              const due = s.dueDate && s.dueDate >= from && s.dueDate <= to ? s.dueDate : null;
              // Name neben dem Balken hinter einer nahen Fixtermin-Fahne beginnen
              const dueX = due ? x(due) + dayW / 2 : -1;
              const labelLeft = Math.max(left + w + 4, dueX >= left + w - 8 && dueX <= left + w + 60 ? dueX + 10 : 0);
              return (
                <div key={s.id} className="flex border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60" style={{ height: ROW_H }}>
                  <button
                    type="button"
                    onClick={() => onSelect(s.id)}
                    className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-line bg-white px-2 text-left hover:bg-slate-50"
                    style={{ width: labelW }}
                  >
                    <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                      <span className="truncate">{s.name}</span>
                      {s.hint && (
                        <span title={s.hint} className="shrink-0">
                          ⚠️
                        </span>
                      )}
                    </span>
                    <span className="truncate text-xs text-muted">{s.subtitle}</span>
                  </button>
                  <div className="relative shrink-0" style={{ width: trackW, ...weekendBg }}>
                    {hasBar && (
                      <button
                        type="button"
                        onClick={() => onSelect(s.id)}
                        title={`${s.name} · ${s.subtitle}`}
                        className={`absolute top-2 flex h-7 items-center overflow-hidden border border-l-4 text-xs font-semibold whitespace-nowrap shadow-sm ${STATUS_STYLE[s.status].bar} ${clippedL ? "rounded-l-none" : "rounded-l-md"} ${clippedR ? "rounded-r-none" : "rounded-r-md"}`}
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
                    )}
                    {hasBar && !inside && (
                      <span className="pointer-events-none absolute top-2 truncate text-xs leading-7 text-muted" style={{ left: labelLeft, maxWidth: Math.max(trackW - labelLeft - 2, 0) }}>
                        {s.name}
                      </span>
                    )}
                    {/* Fixtermin */}
                    {due && (
                      <button
                        type="button"
                        onClick={() => onSelect(s.id)}
                        title={`Fixtermin ${formatDate(due)}`}
                        aria-label={`Fixtermin ${formatDate(due)}`}
                        className="absolute top-0.5 bottom-0.5 z-[6] flex w-4 -translate-x-1/2 flex-col items-center"
                        style={{ left: x(due) + dayW / 2 }}
                      >
                        <span className={`text-[13px] leading-none ${s.dueOverdue ? "animate-pulse" : ""}`}>🚩</span>
                        <span className={`w-0.5 flex-1 ${s.dueOverdue ? "bg-red-600" : "bg-red-500/70"}`} />
                      </button>
                    )}
                    {/* markierte Tage */}
                    {s.dots?.map((d) => (
                      <span
                        key={d}
                        title={`${s.dotTitle ?? "eingeteilt"} am ${formatDate(d)}`}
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
  );
}

function HeaderRow({ labelW, label, small, children }: { labelW: number; label?: string; small?: boolean; children: ReactNode }) {
  return (
    <div className="flex" style={{ height: small ? 24 : 28 }}>
      <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-white px-2 text-xs leading-7 font-semibold text-muted uppercase" style={{ width: labelW }}>
        {label}
      </div>
      <div className="relative flex-1">{children}</div>
    </div>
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
