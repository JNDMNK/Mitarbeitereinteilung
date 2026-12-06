import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live/live-refresh";
import { Placeholder } from "@/components/page-header";
import { QUALIFICATION_BADGES, SITE_STATUS_LABELS, type Qualification, type SiteStatus } from "@/lib/constants";
import { addDays, diffDays, formatDate, formatDayLong, formatDayShort, isIsoDate, isoWeek, mapsUrl, todayIso } from "@/lib/dates";
import { can } from "@/lib/roles";
import { requirePagePermission } from "@/server/page-auth";
import { getManagerOverview, listMeister, type MODay, type MOSite } from "@/server/services/manager-overview";
import { MeisterPicker } from "./meister-picker";

export const metadata: Metadata = { title: "Meine Baustellen" };

const DAYS = 14;

function dayTitle(date: string, today: string) {
  if (date === today) return "Heute";
  if (date === addDays(today, 1)) return "Morgen";
  return null;
}

function period(s: MOSite): string {
  if (s.startDate && s.endDate) return `${formatDate(s.startDate)} – ${formatDate(s.endDate)}`;
  if (s.startDate) return `ab ${formatDate(s.startDate)}`;
  if (s.endDate) return `bis ${formatDate(s.endDate)}`;
  return "ohne Zeitraum";
}

export default async function ManagerSitesPage({ searchParams }: { searchParams: Promise<{ meister?: string; von?: string }> }) {
  const { user } = await requirePagePermission("planning.view");
  const sp = await searchParams;
  const today = todayIso();
  const from = isIsoDate(sp.von) && Math.abs(diffDays(today, sp.von)) <= 365 ? sp.von : today;
  // Einteiler/Admin dürfen jeden Meister ansehen, Meister sich selbst
  const mayPick = can(user.role, "masterdata.edit");
  const ownMeister = user.employee?.qualification === "MEISTER" ? user.employee.id : null;
  const meisterList = mayPick ? await listMeister() : [];
  const managerId = (mayPick && sp.meister) || ownMeister || (mayPick ? meisterList[0]?.id : null);

  if (!managerId) {
    return (
      <>
        <h1 className="mb-4 text-2xl font-bold md:text-3xl">Meine Baustellen</h1>
        <Placeholder text={mayPick ? "Noch kein Meister angelegt (Stammdaten → Mitarbeiter, Ausbildungsstand „Meister“)." : "Diese Ansicht ist für Meister gedacht."} />
      </>
    );
  }
  const o = await getManagerOverview(managerId, from, DAYS);
  if (!o) return <Placeholder text="Meister nicht gefunden." />;
  const siteById = new Map(o.sites.map((s) => [s.id, s]));
  const todayData = o.days.find((d) => d.date === today);
  const peopleToday = todayData ? todayData.sites.reduce((n, s) => n + s.people, 0) : null;
  const unstaffedSoon = o.days.filter((d) => d.date <= addDays(from, 6)).reduce((n, d) => n + d.unstaffed.length, 0);
  const running = o.sites.filter((s) => s.status === "ACTIVE").length;
  const isSelf = managerId === ownMeister;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <LiveRefresh scopes={["planning", "masterdata", "absences"]} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold md:text-3xl">
            {o.manager.color && <span className="size-5 shrink-0 rounded-full ring-1 ring-black/10" style={{ backgroundColor: o.manager.color }} aria-hidden />}
            {isSelf ? "Meine Baustellen" : `Baustellen von ${o.manager.name}`}
          </h1>
          <p className="text-muted">
            {isSelf ? o.manager.name : "Übersicht des Meisters"} · {formatDayShort(o.from)} – {formatDayShort(o.to)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mayPick && <MeisterPicker options={meisterList.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, count: m._count.managedSites }))} value={managerId} />}
          <Link href={`/meine-baustellen?${new URLSearchParams({ ...(mayPick ? { meister: managerId } : {}), von: addDays(from, -7) })}`} className="flex min-h-11 items-center rounded-lg border border-line bg-white px-3 font-semibold hover:bg-slate-50" aria-label="Eine Woche zurück">
            ◀
          </Link>
          {from !== today && (
            <Link href={`/meine-baustellen${mayPick ? `?meister=${managerId}` : ""}`} className="flex min-h-11 items-center rounded-lg border border-line bg-white px-3 font-semibold hover:bg-slate-50">
              Heute
            </Link>
          )}
          <Link href={`/meine-baustellen?${new URLSearchParams({ ...(mayPick ? { meister: managerId } : {}), von: addDays(from, 7) })}`} className="flex min-h-11 items-center rounded-lg border border-line bg-white px-3 font-semibold hover:bg-slate-50" aria-label="Eine Woche vor">
            ▶
          </Link>
        </div>
      </div>

      {/* Kennzahlen */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 md:grid-cols-[repeat(4,minmax(0,1fr))]">
        <Stat label="Baustellen" value={o.sites.length} sub={`${running} aktiv`} />
        <Stat label="Heute vor Ort" value={peopleToday ?? "–"} sub={peopleToday === null ? "außerhalb des Bereichs" : "Monteure"} />
        <Stat label="Unbesetzt (7 Tage)" value={unstaffedSoon} sub="Arbeitstage ohne Einsatz" tone={unstaffedSoon ? "warn" : "ok"} />
        <Stat label="Beginn/Ende (4 Wochen)" value={o.events.length} sub="Termine" />
      </div>

      {o.sites.length === 0 ? (
        <Placeholder text={`${isSelf ? "Dir" : o.manager.name} ist noch keine Baustelle zugeordnet. Zuordnen unter Stammdaten → Baustellen oder in der Planung über ✏️ an der Baustelle.`} />
      ) : (
        <>
          {/* Termine */}
          {o.events.length > 0 && (
            <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line">
              <h2 className="mb-2 text-lg font-bold">📌 Als Nächstes</h2>
              <ul className="divide-y divide-line">
                {o.events.map((e) => {
                  const s = siteById.get(e.siteId)!;
                  const inDays = diffDays(today, e.date);
                  return (
                    <li key={`${e.siteId}-${e.kind}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 text-sm">
                      <span className={`w-24 shrink-0 font-semibold ${inDays <= 2 ? "text-red-700" : ""}`}>{formatDayShort(e.date)}</span>
                      <span className={`rounded-full px-2 text-xs font-bold ${e.kind === "start" ? "bg-green-100 text-green-900" : "bg-slate-200 text-slate-800"}`}>{e.kind === "start" ? "▶ Beginn" : "■ Ende"}</span>
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                        <span className="truncate">{s.name}</span>
                      </span>
                      <span className="text-muted">{inDays === 0 ? "heute" : inDays === 1 ? "morgen" : inDays > 0 ? `in ${inDays} Tagen` : `vor ${-inDays} Tagen`}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Tage */}
          <h2 className="pt-1 text-lg font-bold">👥 Wer ist wann auf meinen Baustellen?</h2>
          {o.days
            .filter((d) => d.workday || d.sites.length > 0)
            .map((d) => (
              <DayCard key={d.date} day={d} today={today} siteById={siteById} />
            ))}

          {/* Liste */}
          <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line">
            <h2 className="mb-2 text-lg font-bold">🏗️ Alle zugeordneten Baustellen</h2>
            <ul className="divide-y divide-line">
              {o.sites.map((s) => (
                <li key={s.id} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                    <span className="font-bold">{s.name}</span>
                    <span className={`rounded-full px-2 text-xs font-semibold ${s.status === "ACTIVE" ? "bg-green-100 text-green-900" : s.status === "DONE" ? "bg-slate-200 text-slate-700" : "bg-amber-100 text-amber-900"}`}>
                      {SITE_STATUS_LABELS[s.status as SiteStatus] ?? s.status}
                    </span>
                    {s.adHoc && <span className="text-xs text-muted">freier Eintrag</span>}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-muted">
                    <span>📅 {period(s)}</span>
                    {s.orderNumber && <span className="font-mono">Projekt-Nr. {s.orderNumber}</span>}
                    {s.customer && <span>Kunde: {s.customer}</span>}
                    {s.address && (
                      <a href={mapsUrl(s.address)} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                        📍 {s.address}
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone = "ok" }: { label: string; value: number | string; sub?: string; tone?: "ok" | "warn" }) {
  return (
    <div className={`rounded-xl p-3 shadow-sm ring-1 ${tone === "warn" ? "bg-amber-50 ring-amber-300" : "bg-white ring-line"}`}>
      <div className="text-sm font-semibold text-muted">{label}</div>
      <div className="text-2xl font-bold">{value}</div>
      {sub && <div className="truncate text-xs text-muted">{sub}</div>}
    </div>
  );
}

function DayCard({ day, today, siteById }: { day: MODay; today: string; siteById: Map<string, MOSite> }) {
  const title = dayTitle(day.date, today);
  const isToday = day.date === today;
  const empty = day.sites.length === 0 && day.unstaffed.length === 0;
  return (
    <article className={`overflow-hidden rounded-xl bg-white shadow-sm ring-1 ${isToday ? "ring-2 ring-brand-600" : "ring-line"}`} aria-label={formatDayLong(day.date)}>
      <header className={`flex items-baseline justify-between gap-2 px-4 py-1.5 ${isToday ? "bg-brand-700 text-white" : "bg-slate-100"}`}>
        <h3 className="font-bold">
          {title ? `${title}, ` : ""}
          {formatDayLong(day.date)}
          {day.holiday && <span className="ml-2 text-sm font-semibold opacity-80">🎉 {day.holiday}</span>}
        </h3>
        <span className="shrink-0 text-xs font-semibold opacity-80">KW {isoWeek(day.date)}</span>
      </header>
      <div className="space-y-2 p-3">
        {empty && <p className="text-sm text-muted">Keine deiner Baustellen eingeplant.</p>}
        {day.sites.map((g) => {
          const s = siteById.get(g.siteId)!;
          return (
            <div key={g.siteId} className="rounded-lg border-l-4 bg-slate-50 px-3 py-2 ring-1 ring-line" style={{ borderLeftColor: s.color }}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold">{s.name}</span>
                <span className="text-xs font-semibold text-muted">{g.people} Person(en)</span>
              </div>
              <ul className="mt-1 space-y-1">
                {g.vehicles.map((v, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="rounded-md bg-white px-1.5 font-mono text-xs font-semibold ring-1 ring-slate-300">{v.time}</span>
                    {v.fixed && <span className="rounded bg-amber-400 px-1.5 text-xs font-bold text-amber-950">{v.fixed}</span>}
                    <span className="min-w-[3.6rem] rounded border-2 border-ink px-1 text-center font-mono text-xs font-bold">{v.plate}</span>
                    {v.crew.length === 0 ? (
                      <span className="text-red-700">ohne Besatzung</span>
                    ) : (
                      v.crew.map((c) => (
                        <span key={c.name} className="rounded bg-white px-1.5 ring-1 ring-line">
                          {c.name} <span className="font-mono text-[10px] text-muted">{QUALIFICATION_BADGES[c.quali as Qualification] ?? ""}</span>
                        </span>
                      ))
                    )}
                    {v.note && <span className="w-full text-xs text-muted italic">{v.note}</span>}
                    {v.warning && <span className="w-full text-xs font-semibold text-red-700">⚠ {v.warning}</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {day.unstaffed.length > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            ⚠ <strong>Nicht eingeplant, obwohl laufend:</strong> {day.unstaffed.map((id) => siteById.get(id)?.name).join(", ")}
          </p>
        )}
      </div>
    </article>
  );
}
