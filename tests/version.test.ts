import { describe, expect, it } from "vitest";
import { parseVersion, versionStep } from "@/lib/version";

describe("Versionsnummern", () => {
  it("liest 1.2.3 und v2.0.0", () => {
    expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("v2.0.0")).toEqual([2, 0, 0]);
    expect(parseVersion("abc")).toBeNull();
  });
  it("erkennt die Art des Updates", () => {
    expect(versionStep("1.0.0", "1.0.1")).toBe("patch");
    expect(versionStep("1.0.9", "1.1.0")).toBe("minor");
    expect(versionStep("1.4.2", "2.0.0")).toBe("major");
    expect(versionStep("1.1.0", "1.1.0")).toBe("same");
    expect(versionStep(null, "1.0.0")).toBeNull();
  });
});

describe("CHANGELOG lesen", () => {
  it("Abschnitte und Punkte", async () => {
    const { parseChangelog } = await import("@/server/system/update-check");
    const notes = parseChangelog("# Änderungen\n\n- Einleitung\n\n## 1.1.0 – 20.12.2026\n\n- Neu: **Wochenplan**\n- Zweite Zeile\n  geht weiter\n\n## 1.0.0 – 13.12.2026\n\n- Erste Version\n");
    expect(notes).toEqual([
      { version: "1.1.0", title: "20.12.2026", items: ["Neu: Wochenplan", "Zweite Zeile geht weiter"] },
      { version: "1.0.0", title: "13.12.2026", items: ["Erste Version"] },
    ]);
  });
});
