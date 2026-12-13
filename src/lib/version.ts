// Versionsnummer der App (aus package.json, beim Bauen eingesetzt).
// Schema: GROSS.MITTEL.KLEIN – kleines Update 1.0.0 → 1.0.1, größere Änderung → 1.1.0, großes Release → 2.0.0

export const APP_VERSION: string = process.env.APP_VERSION || "0.0.0";

/** "1.2.3" -> [1, 2, 3]; null bei ungültiger Angabe */
export function parseVersion(v: string | null | undefined): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec((v ?? "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Art des Sprungs von a nach b (für „Update verfügbar“) */
export function versionStep(from: string | null | undefined, to: string | null | undefined): "major" | "minor" | "patch" | "same" | null {
  const a = parseVersion(from);
  const b = parseVersion(to);
  if (!a || !b) return null;
  if (b[0] !== a[0]) return b[0] > a[0] ? "major" : "same";
  if (b[1] !== a[1]) return b[1] > a[1] ? "minor" : "same";
  return b[2] > a[2] ? "patch" : "same";
}

export const STEP_LABEL = { major: "großes Release", minor: "größere Änderung", patch: "kleines Update" } as const;
