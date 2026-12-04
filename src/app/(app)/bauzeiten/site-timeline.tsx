"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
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

export function SiteTimeline({ sites, from, to, months, today }: { sites: TimelineSite[]; from: string; to: string; months: MonthsOption; today: string }) {
  const [shown, setShown] = useState<Record<SiteStatus, boolean>>({ PLANNED: true, ACTIVE: true, DONE: true });
  const [query, setQuery] = useState("");
  const [showAdHoc, setShowAdHoc] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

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
        (!q || [s.name, s.customer, s.address, s.orderNumber].some((v) => v?.toLowerCase().includes(q))),
    )
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      status: asStatus(s.status),
      startDate: s.startDate,
      endDate: s.endDate,
      subtitle: `${SITE_STATUS_LABELS[asStatus(s.status)]}${s.adHoc ? " · frei" : ""} · ${periodText(s)}`,
      hint: statusHint(s, today),
      dots: s.plannedDays,
    }));
  const site = selected ? sites.find((s) => s.id === selected) : undefined;

  return (
    <div className="space-y-3">
      {/* Steuerleiste */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-sm ring-1 ring-line md:p-3">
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
          <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted md:flex">
            <span className="inline-block size-2 rounded-full bg-ink" aria-hidden /> eingeteilt
            <span className="ml-2 inline-block h-3 w-0.5 bg-brand-600" aria-hidden /> heute
          </span>
        </div>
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

      {site && <SiteDetail key={site.id} site={site} today={today} from={from} to={to} onClose={() => setSelected(null)} />}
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
