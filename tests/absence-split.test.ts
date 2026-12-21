import { describe, expect, it } from "vitest";
import { removeDaysFromRange } from "@/lib/absence-split";

describe("removeDaysFromRange", () => {
  const S = "2026-08-03";
  const E = "2026-08-14";
  it("teilt bei einem Tag in der Mitte", () => {
    expect(removeDaysFromRange(S, E, "2026-08-07", "2026-08-07")).toEqual([
      { startDate: "2026-08-03", endDate: "2026-08-06" },
      { startDate: "2026-08-08", endDate: "2026-08-14" },
    ]);
  });
  it("kürzt am Anfang und am Ende", () => {
    expect(removeDaysFromRange(S, E, S, S)).toEqual([{ startDate: "2026-08-04", endDate: E }]);
    expect(removeDaysFromRange(S, E, "2026-08-13", E)).toEqual([{ startDate: S, endDate: "2026-08-12" }]);
  });
  it("entfernt alles, auch bei überstehendem Bereich", () => {
    expect(removeDaysFromRange(S, E, "2026-08-01", "2026-08-20")).toEqual([]);
    expect(removeDaysFromRange(S, S, S, S)).toEqual([]);
  });
  it("lässt fremde Tage unverändert und geht über Monatsgrenzen", () => {
    expect(removeDaysFromRange(S, E, "2026-09-01", "2026-09-02")).toEqual([{ startDate: S, endDate: E }]);
    expect(removeDaysFromRange("2026-07-27", "2026-08-07", "2026-07-31", "2026-08-03")).toEqual([
      { startDate: "2026-07-27", endDate: "2026-07-30" },
      { startDate: "2026-08-04", endDate: "2026-08-07" },
    ]);
  });
});
