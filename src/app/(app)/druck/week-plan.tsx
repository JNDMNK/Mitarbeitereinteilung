/* eslint-disable @next/next/no-img-element -- Logo aus /api/logo */
import { holidayName } from "@/lib/holidays";
import { formatDayShort, formatDate, isoWeek } from "@/lib/dates";
import { fixedLabel, timeRange } from "@/lib/planning-logic";
import type { PEmployee, PVehicle } from "@/lib/planning-types";
import type { DayView, Indexes, VehicleSlot, AssignmentItem } from "@/lib/planning-view";

type Cell = { crew: PEmployee[]; items: AssignmentItem[]; unavailable?: string };

/** Wochenplan zum Aushängen: Zeilen = Fahrzeuge/Räume, Spalten = Tage (A4 quer) */
export function WeekPlan({
  days,
  idx,
  company,
  logo,
  printed,
  hiddenNames,
}: {
  days: DayView[];
  idx: Indexes;
  company: string;
  logo: string | null;
  printed: string;
  hiddenNames: string[];
}) {
  const name = (e: PEmployee) => idx.names.get(e.id) ?? `${e.lastName} ${e.firstName[0]}.`;
  // Fahrzeug -> Tag -> Zelle
  const rows = new Map<string, { vehicle: PVehicle; cells: Map<string, Cell> }>();
  const cellOf = (v: PVehicle, date: string) => {
    let r = rows.get(v.id);
    if (!r) rows.set(v.id, (r = { vehicle: v, cells: new Map() }));
    let c = r.cells.get(date);
    if (!c) r.cells.set(date, (c = { crew: [], items: [] }));
    return c;
  };
  for (const d of days) {
    for (const g of d.sites)
      for (const it of g.items) {
        const c = cellOf(it.vehicle, d.date);
        c.items.push(it);
        if (c.crew.length === 0) c.crew = it.crew;
      }
    const pool = (s: VehicleSlot) => {
      if (s.crew.length === 0 && !s.unavailable) return;
      const c = cellOf(s.vehicle, d.date);
      if (c.crew.length === 0) c.crew = s.crew;
      if (s.unavailable?.outage) c.unavailable = s.unavailable.short;
    };
    d.poolVehicles.forEach(pool);
    d.rooms.forEach(pool);
  }
  // nur Ausfall ohne jede Einteilung in der Woche: nicht als eigene Zeile
  const list = [...rows.values()]
    .filter((r) => [...r.cells.values()].some((c) => c.crew.length || c.items.length))
    .sort(
      (a, b) =>
        Number(a.vehicle.kind === "ROOM") - Number(b.vehicle.kind === "ROOM") ||
        a.vehicle.sortOrder - b.vehicle.sortOrder ||
        a.vehicle.name.localeCompare(b.vehicle.name),
    );
  const first = days[0].date;
  const last = days[days.length - 1].date;

  return (
    <section className="print-landscape mb-8 rounded-xl bg-white p-4 text-[11px] leading-snug text-black shadow-sm ring-1 ring-line print:mb-0 print:rounded-none print:p-0 print:shadow-none print:ring-0">
      <header className="mb-2 flex items-start justify-between gap-4 border-b-2 border-black pb-1">
        <div className="min-w-0">
          <p className="text-xs">{company}</p>
          <h1 className="text-xl font-bold">
            Wochenplan KW {isoWeek(first)} · {formatDate(first)} – {formatDate(last)}
          </h1>
          <p className="text-[10px]">
            gedruckt {printed}
            {hiddenNames.length > 0 && ` · ohne Abteilung(en): ${hiddenNames.join(", ")}`} · Änderungen möglich – aktuell immer in der App
          </p>
        </div>
        {logo && <img src={logo} alt="" className="max-h-12 w-24 min-w-0 shrink-0 object-contain sm:w-36" />}
      </header>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            <col className="w-[11%]" />
            {days.map((d) => (
              <col key={d.date} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="border border-black bg-slate-100 p-1 text-left">Fahrzeug</th>
              {days.map((d) => (
                <th key={d.date} className="border border-black bg-slate-100 p-1 text-left">
                  {formatDayShort(d.date)}
                  {holidayName(d.date) && <span className="block text-[10px] font-normal">🎉 {holidayName(d.date)}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr>
                <td colSpan={days.length + 1} className="border border-black p-2 italic">
                  In dieser Woche ist noch nichts eingeteilt.
                </td>
              </tr>
            )}
            {list.map((r) => (
              <tr key={r.vehicle.id} className="break-inside-avoid align-top">
                <th scope="row" className="border border-black p-1 text-left font-normal">
                  {r.vehicle.kind === "ROOM" ? <strong>🏠 {r.vehicle.name}</strong> : <strong className="font-mono">{r.vehicle.licensePlate}</strong>}
                  {r.vehicle.kind !== "ROOM" && <span className="block text-[10px]">{r.vehicle.name}</span>}
                </th>
                {days.map((d) => {
                  const c = r.cells.get(d.date);
                  return (
                    <td key={d.date} className="border border-black p-1">
                      {c?.unavailable && <div className="font-bold">🔧 {c.unavailable}</div>}
                      {c?.items.map((it) => {
                        const site = it.assignment.siteId ? idx.sites.get(it.assignment.siteId) : undefined;
                        return (
                          <div key={it.assignment.id} className="mb-0.5">
                            <span className="font-mono">{timeRange(it.assignment.startMin, it.assignment.endMin)}</span>{" "}
                            {it.assignment.fixed && <span className="rounded border border-black px-0.5 font-bold">{fixedLabel(it.assignment)}</span>}{" "}
                            <strong>{site?.name ?? "?"}</strong>
                          </div>
                        );
                      })}
                      {c && c.crew.length > 0 && <div className="mt-0.5 text-[10px]">👥 {c.crew.map(name).join(", ")}</div>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="break-inside-avoid align-top">
              <th scope="row" className="border border-black bg-slate-50 p-1 text-left">
                Abwesend
              </th>
              {days.map((d) => (
                <td key={d.date} className="border border-black bg-slate-50 p-1 text-[10px]">
                  {d.absent.map((a) => (
                    <div key={a.employee.id}>
                      <strong className="font-mono">{a.type?.code}</strong> {name(a.employee)}
                    </div>
                  ))}
                </td>
              ))}
            </tr>
            <tr className="break-inside-avoid align-top">
              <th scope="row" className="border border-black bg-slate-50 p-1 text-left">
                Nicht eingeteilt
              </th>
              {days.map((d) => (
                <td key={d.date} className="border border-black bg-slate-50 p-1 text-[10px]">
                  {d.poolEmployees.filter((p) => !p.absence).map((p) => name(p.employee)).join(", ") || "–"}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
