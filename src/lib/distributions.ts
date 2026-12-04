// Verteilerbau – gemeinsam für Server (Prüfung) und Client (Anzeige)
import type { Role } from "./roles";
import { diffDays } from "./dates";

export const DISTRIBUTION_STATUSES = ["PLANNED", "ACTIVE", "DONE"] as const;
export type DistributionStatus = (typeof DISTRIBUTION_STATUSES)[number];
export const DISTRIBUTION_STATUS_LABELS: Record<DistributionStatus, string> = {
  PLANNED: "geplant",
  ACTIVE: "in Arbeit",
  DONE: "erledigt",
};

type AccessUser = { role: Role; distributionAccess: boolean };

/** Darf den Verteilerbau sehen und den Status ändern (Admin immer, sonst mit Freigabe am Benutzer) */
export function canSeeDistributions(u: AccessUser | null | undefined): boolean {
  if (!u) return false;
  if (u.role === "ADMIN") return true;
  return (u.role === "PLANNER" || u.role === "EMPLOYEE") && u.distributionAccess;
}

/** Darf Verteilungen anlegen, bearbeiten und löschen (Admin, Einteiler mit Freigabe) */
export function canEditDistributions(u: AccessUser | null | undefined): boolean {
  if (!u) return false;
  return u.role === "ADMIN" || (u.role === "PLANNER" && u.distributionAccess);
}

export function asDistributionStatus(s: string): DistributionStatus {
  return (DISTRIBUTION_STATUSES as readonly string[]).includes(s) ? (s as DistributionStatus) : "PLANNED";
}

/** Fixtermin-Ampel: wie dringend ist die Verteilung? */
export type DueState = { tone: "none" | "ok" | "soon" | "today" | "overdue" | "done"; text: string; days: number | null };

export function dueState(d: { dueDate: string | null; status: string; endDate?: string | null }, today: string): DueState {
  if (!d.dueDate) return { tone: "none", text: "", days: null };
  const days = diffDays(today, d.dueDate);
  if (asDistributionStatus(d.status) === "DONE") return { tone: "done", text: "erledigt", days };
  if (days < 0) return { tone: "overdue", text: `${-days} ${-days === 1 ? "Tag" : "Tage"} überfällig`, days };
  if (days === 0) return { tone: "today", text: "muss heute raus", days };
  if (days <= 5) return { tone: "soon", text: `noch ${days} ${days === 1 ? "Tag" : "Tage"}`, days };
  return { tone: "ok", text: `noch ${days} Tage`, days };
}

/** Geplantes Bauende liegt nach dem Fixtermin? */
export function endsAfterDue(d: { dueDate: string | null; endDate: string | null }): boolean {
  return !!d.dueDate && !!d.endDate && d.endDate > d.dueDate;
}
