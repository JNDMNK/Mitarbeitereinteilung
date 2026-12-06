import { describe, expect, it } from "vitest";
import { canEditDistributions, canSeeDistributions, distributionsOnDay, dueState, endsAfterDue } from "@/lib/distributions";

describe("Verteilerbau – Rechte", () => {
  it("Admin immer, sonst nur mit Freigabe", () => {
    expect(canSeeDistributions({ role: "ADMIN", distributionAccess: false })).toBe(true);
    expect(canSeeDistributions({ role: "PLANNER", distributionAccess: false })).toBe(false);
    expect(canSeeDistributions({ role: "PLANNER", distributionAccess: true })).toBe(true);
    expect(canSeeDistributions({ role: "EMPLOYEE", distributionAccess: true })).toBe(true);
    expect(canSeeDistributions({ role: "DISPLAY", distributionAccess: true })).toBe(false);
  });
  it("bearbeiten: Admin und freigegebene Einteiler, Mitarbeiter nie", () => {
    expect(canEditDistributions({ role: "ADMIN", distributionAccess: false })).toBe(true);
    expect(canEditDistributions({ role: "PLANNER", distributionAccess: true })).toBe(true);
    expect(canEditDistributions({ role: "PLANNER", distributionAccess: false })).toBe(false);
    expect(canEditDistributions({ role: "EMPLOYEE", distributionAccess: true })).toBe(false);
  });
});

describe("Verteilerbau – Fixtermin", () => {
  const today = "2026-12-04";
  it("Ampel", () => {
    expect(dueState({ dueDate: null, status: "PLANNED" }, today).tone).toBe("none");
    expect(dueState({ dueDate: "2026-12-20", status: "PLANNED" }, today)).toMatchObject({ tone: "ok", days: 16 });
    expect(dueState({ dueDate: "2026-12-07", status: "ACTIVE" }, today)).toMatchObject({ tone: "soon", text: "noch 3 Tage" });
    expect(dueState({ dueDate: "2026-12-04", status: "ACTIVE" }, today).tone).toBe("today");
    expect(dueState({ dueDate: "2026-12-03", status: "ACTIVE" }, today)).toMatchObject({ tone: "overdue", text: "1 Tag überfällig" });
    expect(dueState({ dueDate: "2026-12-01", status: "DONE" }, today).tone).toBe("done");
  });
  it("Bauende nach Fixtermin", () => {
    expect(endsAfterDue({ dueDate: "2026-12-10", endDate: "2026-12-11" })).toBe(true);
    expect(endsAfterDue({ dueDate: "2026-12-10", endDate: "2026-12-10" })).toBe(false);
    expect(endsAfterDue({ dueDate: null, endDate: "2026-12-10" })).toBe(false);
  });
});

describe("Verteilerbau – Tagesansicht im Raum", () => {
  const mk = (id: string, startDate: string | null, endDate: string | null, dueDate: string | null, status = "PLANNED") => ({ id, startDate, endDate, dueDate, status });
  const list = [
    mk("a", "2026-12-01", "2026-12-03", "2026-12-04"),
    mk("b", "2026-12-02", null, null, "ACTIVE"),
    mk("c", "2026-12-02", null, null, "DONE"),
    mk("d", null, null, "2026-12-10"),
  ];
  const ids = (date: string) => distributionsOnDay(list, date).map((x) => x.d.id);
  it("im Bauzeitraum, offenes Ende nur solange nicht erledigt", () => {
    expect(ids("2026-12-01")).toEqual(["a"]);
    expect(ids("2026-12-03")).toEqual(["a", "b"]);
    expect(ids("2026-12-20")).toEqual(["b"]);
  });
  it("Fixtermin am Tag zählt auch außerhalb des Zeitraums", () => {
    const day = distributionsOnDay(list, "2026-12-04");
    expect(day.find((x) => x.d.id === "a")).toMatchObject({ working: false, dueToday: true });
    // Fixtermin heute steht vorne
    expect(ids("2026-12-10")).toEqual(["d", "b"]);
  });
  it("Vorwarnung bis 3 Tage vor dem Fixtermin, nur offene", () => {
    expect(distributionsOnDay(list, "2026-12-07").find((x) => x.d.id === "d")).toMatchObject({ working: false, dueIn: 3 });
    expect(ids("2026-12-06")).not.toContain("d");
    const done = [mk("e", null, null, "2026-12-10", "DONE")];
    expect(distributionsOnDay(done, "2026-12-08")).toEqual([]);
  });
});
