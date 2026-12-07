/** erlaubte Dateitypen für Pläne/Fotos der Baustellen */
export const SITE_FILE_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
} as const;
export type SiteFileExt = keyof typeof SITE_FILE_TYPES;
type Ext = SiteFileExt;

/** Dateityp anhand der ersten Bytes (nicht der Endung trauen) */
export function detectSiteFileType(b: Uint8Array): Ext | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 5 && ascii(0, 5) === "%PDF-") return "pdf";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  // iPhone-Fotos (HEIC/HEIF)
  if (b.length >= 12 && ascii(4, 8) === "ftyp" && ["heic", "heix", "hevc", "mif1", "msf1", "heif"].includes(ascii(8, 12))) return "heic";
  return null;
}
