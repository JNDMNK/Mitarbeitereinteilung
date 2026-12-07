import { describe, expect, it } from "vitest";
import { fillTemplate } from "@/lib/message-templates";
import { detectSiteFileType } from "@/lib/site-file-types";

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("Nachrichten-Vorlagen", () => {
  it("ersetzt Platzhalter", () => {
    expect(fillTemplate("{datum}: Treffpunkt Lager", "2026-12-08", "2026-12-07")).toBe("Di, 08.12.: Treffpunkt Lager");
    expect(fillTemplate("Heute {heute}, morgen {morgen}", "2026-12-08", "2026-12-31")).toBe("Heute Do, 31.12., morgen Fr, 01.01.");
    expect(fillTemplate("ohne Platzhalter", "2026-12-08")).toBe("ohne Platzhalter");
  });
});

describe("Baustellen-Dateien", () => {
  it("erkennt den Typ am Inhalt, nicht an der Endung", () => {
    expect(detectSiteFileType(bytes("%PDF-1.7\n"))).toBe("pdf");
    expect(detectSiteFileType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(detectSiteFileType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(detectSiteFileType(bytes("RIFF", [0, 0, 0, 0], "WEBP"))).toBe("webp");
    expect(detectSiteFileType(bytes([0, 0, 0, 0x18], "ftypheic"))).toBe("heic");
    expect(detectSiteFileType(bytes("<html><script>"))).toBeNull();
    expect(detectSiteFileType(bytes("<svg xmlns="))).toBeNull();
    expect(detectSiteFileType(new Uint8Array())).toBeNull();
  });
});
