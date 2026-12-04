import { addDays, addMonths } from "./dates";

export const MONTH_OPTIONS = [1, 3, 6, 12] as const;
export type MonthsOption = (typeof MONTH_OPTIONS)[number];

/** Zeitraum aus den Suchparametern (?von=YYYY-MM&monate=N); Standard: ab Vormonat, 3 Monate */
export function rangeFromParams(sp: { von?: string; monate?: string }, today: string): { from: string; to: string; months: MonthsOption } {
  const months = (MONTH_OPTIONS as readonly number[]).includes(Number(sp.monate)) ? (Number(sp.monate) as MonthsOption) : 3;
  const thisMonth = today.slice(0, 8) + "01";
  const from = /^\d{4}-\d{2}$/.test(sp.von ?? "") ? `${sp.von}-01` : months >= 3 ? addMonths(thisMonth, -1) : thisMonth;
  const to = addDays(addMonths(from, months), -1);
  return { from, to, months };
}
