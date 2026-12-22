import { describe, expect, it } from "vitest";
import { canOrderDrawings, canSeeDrawings, compareDrawings, drawingDue } from "@/lib/drawings";
import { drawingCreateSchema, drawingUpdateSchema } from "@/lib/masterdata-schemas";

describe("Zeichner-Aufträge – Rechte", () => {
  it("sehen: Admin immer, sonst nur mit Freigabe", () => {
    expect(canSeeDrawings({ role: "ADMIN", drawingAccess: "NONE" })).toBe(true);
    expect(canSeeDrawings({ role: "EMPLOYEE", drawingAccess: "NONE" })).toBe(false);
    expect(canSeeDrawings({ role: "EMPLOYEE", drawingAccess: "ORDERER" })).toBe(true);
    expect(canSeeDrawings({ role: "PLANNER", drawingAccess: "DRAWER" })).toBe(true);
    expect(canSeeDrawings({ role: "DISPLAY", drawingAccess: "ORDERER" })).toBe(false);
    expect(canSeeDrawings({ role: "EMPLOYEE", drawingAccess: "quatsch" })).toBe(false);
  });
  it("erteilen: Admin und Auftraggeber, nicht die Zeichnerin", () => {
    expect(canOrderDrawings({ role: "ADMIN", drawingAccess: "NONE" })).toBe(true);
    expect(canOrderDrawings({ role: "EMPLOYEE", drawingAccess: "ORDERER" })).toBe(true);
    expect(canOrderDrawings({ role: "EMPLOYEE", drawingAccess: "DRAWER" })).toBe(false);
    expect(canOrderDrawings({ role: "DISPLAY", drawingAccess: "ORDERER" })).toBe(false);
  });
});

describe("Zeichner-Aufträge – Termin und Sortierung", () => {
  const today = "2026-12-22";
  it("Ampel", () => {
    expect(drawingDue({ dueDate: null, status: "OPEN" }, today).tone).toBe("none");
    expect(drawingDue({ dueDate: "2026-12-30", status: "OPEN" }, today).tone).toBe("ok");
    expect(drawingDue({ dueDate: "2026-12-24", status: "OPEN" }, today)).toMatchObject({ tone: "soon", text: "noch 2 Tage" });
    expect(drawingDue({ dueDate: "2026-12-22", status: "IN_PROGRESS" }, today).tone).toBe("today");
    expect(drawingDue({ dueDate: "2026-12-21", status: "OPEN" }, today)).toMatchObject({ tone: "overdue", text: "1 Tag überfällig" });
    expect(drawingDue({ dueDate: "2026-12-01", status: "DONE" }, today).tone).toBe("done");
  });
  it("dringend zuerst, dann Termin", () => {
    const a = { projectNumber: "1", priority: "NORMAL", dueDate: "2026-12-23" };
    const b = { projectNumber: "2", priority: "URGENT", dueDate: "2026-12-30" };
    const c = { projectNumber: "3", priority: "NORMAL", dueDate: null };
    expect([c, a, b].sort(compareDrawings).map((x) => x.projectNumber)).toEqual(["2", "1", "3"]);
  });
});

describe("Zeichner-Aufträge – Eingaben", () => {
  it("Projekt-Nr. und Aufgabe sind Pflicht, Rest hat Standardwerte", () => {
    expect(drawingCreateSchema.safeParse({ projectNumber: "", title: "x" }).success).toBe(false);
    const ok = drawingCreateSchema.parse({ projectNumber: " 12345 ", title: "Plan ändern" });
    expect(ok).toMatchObject({ projectNumber: "12345", priority: "NORMAL", status: "OPEN", dueDate: null, filePath: null });
  });
  it("Teil-Änderung überschreibt nichts mit Standardwerten", () => {
    const p = drawingUpdateSchema.parse({ version: 2, status: "DONE" });
    expect(p).toEqual({ version: 2, status: "DONE" });
  });
});
