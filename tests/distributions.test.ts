import { describe, expect, it } from "vitest";
import { canEditDistributions, canSeeDistributions, dueState, endsAfterDue } from "@/lib/distributions";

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
