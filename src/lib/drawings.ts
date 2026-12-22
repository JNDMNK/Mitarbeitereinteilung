// Zeichner-Aufträge – gemeinsam für Server (Prüfung) und Client (Anzeige)
import type { Role } from "./roles";
import { diffDays } from "./dates";

export const DRAWING_ACCESS = ["NONE", "ORDERER", "DRAWER"] as const;
export type DrawingAccess = (typeof DRAWING_ACCESS)[number];
export const DRAWING_ACCESS_LABELS: Record<DrawingAccess, string> = {
  NONE: "kein Zugriff",
  ORDERER: "Aufträge erteilen (z. B. Meister)",
  DRAWER: "Zeichnerin (Aufträge bearbeiten)",
};

export const DRAWING_STATUSES = ["OPEN", "IN_PROGRESS", "DONE"] as const;
export type DrawingStatus = (typeof DRAWING_STATUSES)[number];
export const DRAWING_STATUS_LABELS: Record<DrawingStatus, string> = { OPEN: "offen", IN_PROGRESS: "in Arbeit", DONE: "erledigt" };

export const DRAWING_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type DrawingPriority = (typeof DRAWING_PRIORITIES)[number];
export const DRAWING_PRIORITY_LABELS: Record<DrawingPriority, string> = { LOW: "niedrig", NORMAL: "normal", HIGH: "hoch", URGENT: "dringend" };
export const DRAWING_PRIORITY_STYLE: Record<DrawingPriority, string> = {
  LOW: "bg-slate-100 text-slate-700",
  NORMAL: "bg-sky-100 text-sky-900",
  HIGH: "bg-amber-100 text-amber-900",
  URGENT: "bg-red-600 text-white",
};
const PRIORITY_RANK: Record<DrawingPriority, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

type AccessUser = { role: Role; drawingAccess: string };

export function asDrawingAccess(s: string | null | undefined): DrawingAccess {
  return (DRAWING_ACCESS as readonly string[]).includes(s ?? "") ? (s as DrawingAccess) : "NONE";
}
export function asDrawingStatus(s: string): DrawingStatus {
  return (DRAWING_STATUSES as readonly string[]).includes(s) ? (s as DrawingStatus) : "OPEN";
}
export function asDrawingPriority(s: string): DrawingPriority {
  return (DRAWING_PRIORITIES as readonly string[]).includes(s) ? (s as DrawingPriority) : "NORMAL";
}

/** Darf die Zeichner-Aufträge sehen (Admin immer, Einteiler/Mitarbeiter mit Freigabe) */
export function canSeeDrawings(u: AccessUser | null | undefined): boolean {
  if (!u) return false;
  if (u.role === "ADMIN") return true;
  return (u.role === "PLANNER" || u.role === "EMPLOYEE") && asDrawingAccess(u.drawingAccess) !== "NONE";
}

/** Darf Aufträge anlegen, ändern und zurückziehen */
export function canOrderDrawings(u: AccessUser | null | undefined): boolean {
  if (!u) return false;
  return u.role === "ADMIN" || ((u.role === "PLANNER" || u.role === "EMPLOYEE") && asDrawingAccess(u.drawingAccess) === "ORDERER");
}

/** Darf den Status ändern (Zeichnerin, Auftraggeber, Admin) */
export function canWorkDrawings(u: AccessUser | null | undefined): boolean {
  return canSeeDrawings(u);
}

/** Fälligkeits-Ampel */
export type DrawingDue = { tone: "none" | "ok" | "soon" | "today" | "overdue" | "done"; text: string };
export function drawingDue(d: { dueDate: string | null; status: string }, today: string): DrawingDue {
  if (!d.dueDate) return { tone: "none", text: "" };
  if (asDrawingStatus(d.status) === "DONE") return { tone: "done", text: "erledigt" };
  const days = diffDays(today, d.dueDate);
  if (days < 0) return { tone: "overdue", text: `${-days} ${-days === 1 ? "Tag" : "Tage"} überfällig` };
  if (days === 0) return { tone: "today", text: "heute fällig" };
  if (days <= 3) return { tone: "soon", text: `noch ${days} ${days === 1 ? "Tag" : "Tage"}` };
  return { tone: "ok", text: `noch ${days} Tage` };
}

/** Sortierung: dringend zuerst, dann Termin */
export function compareDrawings(
  a: { priority: string; dueDate: string | null; projectNumber: string },
  b: { priority: string; dueDate: string | null; projectNumber: string },
): number {
  const p = PRIORITY_RANK[asDrawingPriority(a.priority)] - PRIORITY_RANK[asDrawingPriority(b.priority)];
  if (p !== 0) return p;
  const d = (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  return d !== 0 ? d : a.projectNumber.localeCompare(b.projectNumber);
}
