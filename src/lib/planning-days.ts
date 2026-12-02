import { addDays, isWeekend } from "./dates";
import { holidayName } from "./holidays";

export const VISIBLE_DAYS = 3;

/** Welche Tage ausgeblendet werden; `true` = Wochenende und Feiertage, `false` = nichts */
export type DayHide = boolean | { weekends: boolean; holidays: boolean };

/** Wird der Tag bei dieser Einstellung ausgeblendet? */
export function isHiddenDay(iso: string, hide: DayHide): boolean {
  const h = typeof hide === "boolean" ? { weekends: hide, holidays: hide } : hide;
  return (h.weekends && isWeekend(iso)) || (h.holidays && holidayName(iso) !== null);
}

/** Erster sichtbarer Tag: ausgeblendete Tage -> nächster sichtbarer Tag */
export function normalizeStart(start: string, hide: DayHide): string {
  let d = start;
  for (let i = 0; i < 14 && isHiddenDay(d, hide); i++) d = addDays(d, 1);
  return d;
}

/** Die sichtbaren Tage ab `start` (ausgeblendete Tage übersprungen) */
export function visibleDays(start: string, hide: DayHide, count = VISIBLE_DAYS): string[] {
  const out: string[] = [];
  let d = normalizeStart(start, hide);
  while (out.length < count) {
    if (!isHiddenDay(d, hide)) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

/** Einen (sichtbaren) Tag vor oder zurück: Fr -> Mo bzw. Mo -> Fr bei ausgeblendetem Wochenende */
export function stepDay(start: string, dir: 1 | -1, hide: DayHide): string {
  let d = addDays(start, dir);
  for (let i = 0; i < 14 && isHiddenDay(d, hide); i++) d = addDays(d, dir);
  return d;
}
