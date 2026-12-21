import { addDays } from "./dates";

/**
 * Zeitraum [start, end] ohne die Tage [from, to].
 * Ergebnis: 0 Teile (alles entfernt), 1 Teil (am Rand gekürzt) oder 2 Teile (Lücke in der Mitte).
 */
export function removeDaysFromRange(start: string, end: string, from: string, to: string): { startDate: string; endDate: string }[] {
  if (from > to) [from, to] = [to, from];
  if (to < start || from > end) return [{ startDate: start, endDate: end }];
  const parts: { startDate: string; endDate: string }[] = [];
  if (from > start) parts.push({ startDate: start, endDate: addDays(from, -1) });
  if (to < end) parts.push({ startDate: addDays(to, 1), endDate: end });
  return parts;
}
