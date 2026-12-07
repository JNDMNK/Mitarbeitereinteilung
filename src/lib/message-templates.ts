import { addDays, formatDayShort, todayIso } from "./dates";

export const TEMPLATE_PLACEHOLDERS = ["{datum}", "{heute}", "{morgen}"] as const;

/** Platzhalter {datum} (gewählter Tag), {heute}, {morgen} ersetzen */
export function fillTemplate(body: string, date: string, today = todayIso()): string {
  return body
    .replaceAll("{datum}", formatDayShort(date))
    .replaceAll("{heute}", formatDayShort(today))
    .replaceAll("{morgen}", formatDayShort(addDays(today, 1)));
}
