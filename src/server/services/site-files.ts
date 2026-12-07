import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { audit } from "../audit";
import { db } from "../db";
import { env } from "../env";
import { badRequest, notFound } from "../errors";
import { publishChange } from "../events";
import { detectSiteFileType, SITE_FILE_TYPES as TYPES, type SiteFileExt as Ext } from "@/lib/site-file-types";

export { detectSiteFileType };

/** unter 10 MB bleiben (Next.js puffert Anfragen durch den Proxy bis 10 MB) */
export const SITE_FILE_MAX_BYTES = 9 * 1024 * 1024;
export const SITE_FILES_PER_SITE = 30;

function dir() {
  return path.resolve(env().dataDir, "uploads", "sites");
}

function safePath(stored: string): string | null {
  if (!/^[a-f0-9]{32}\.(pdf|png|jpg|webp|heic)$/.test(stored)) return null;
  return path.join(dir(), stored);
}

/** Dateiname säubern (nur zur Anzeige / zum Herunterladen) */
function cleanName(name: string, ext: Ext): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 120) || `Datei.${ext}`;
  return base;
}

export async function saveSiteFile(actorId: string, siteId: string, name: string, data: Uint8Array) {
  if (data.byteLength === 0) throw badRequest("Die Datei ist leer.");
  if (data.byteLength > SITE_FILE_MAX_BYTES) throw badRequest("Die Datei darf höchstens 9 MB groß sein.");
  const ext = detectSiteFileType(data);
  if (!ext) throw badRequest("Erlaubt sind PDF und Fotos (JPG, PNG, WebP, HEIC).");
  const site = await db.site.findUnique({ where: { id: siteId }, select: { name: true, _count: { select: { files: true } } } });
  if (!site) throw notFound("Baustelle nicht gefunden.");
  if (site._count.files >= SITE_FILES_PER_SITE) throw badRequest(`Höchstens ${SITE_FILES_PER_SITE} Dateien je Baustelle.`);

  await mkdir(dir(), { recursive: true });
  const stored = `${randomBytes(16).toString("hex")}.${ext}`;
  await writeFile(path.join(dir(), stored), data);
  const display = cleanName(name, ext);
  const file = await db.$transaction(async (tx) => {
    const f = await tx.siteFile.create({
      data: { siteId, name: display, mime: TYPES[ext], size: data.byteLength, storedName: stored, uploadedById: actorId },
      select: { id: true, name: true, mime: true, size: true, createdAt: true },
    });
    await audit(tx, { userId: actorId, action: "site.file", entityType: "Site", entityId: siteId, summary: `Datei „${display}“ zur Baustelle „${site.name}“ hinzugefügt` });
    return f;
  });
  publishChange({ scope: "masterdata", userId: actorId });
  return file;
}

export async function deleteSiteFile(actorId: string, siteId: string, fileId: string) {
  const f = await db.siteFile.findUnique({ where: { id: fileId }, select: { siteId: true, name: true, storedName: true, site: { select: { name: true } } } });
  if (!f || f.siteId !== siteId) throw notFound("Datei nicht gefunden.");
  await db.$transaction(async (tx) => {
    await tx.siteFile.delete({ where: { id: fileId } });
    await audit(tx, { userId: actorId, action: "site.file", entityType: "Site", entityId: siteId, summary: `Datei „${f.name}“ von Baustelle „${f.site.name}“ gelöscht` });
  });
  const p = safePath(f.storedName);
  if (p) await unlink(p).catch(() => {});
  publishChange({ scope: "masterdata", userId: actorId });
  return { ok: true };
}

export async function readSiteFile(fileId: string): Promise<{ data: Buffer; mime: string; name: string } | null> {
  const f = await db.siteFile.findUnique({ where: { id: fileId }, select: { storedName: true, mime: true, name: true } });
  if (!f) return null;
  const p = safePath(f.storedName);
  if (!p) return null;
  try {
    return { data: await readFile(p), mime: f.mime, name: f.name };
  } catch {
    return null;
  }
}

/** Dateien ohne Datenbankeintrag löschen (z. B. nach Löschen der Baustelle) – älter als 1 Stunde */
export async function sweepOrphanSiteFiles(now = Date.now()): Promise<number> {
  let names: string[];
  try {
    names = await readdir(dir());
  } catch {
    return 0;
  }
  const known = new Set((await db.siteFile.findMany({ select: { storedName: true } })).map((f) => f.storedName));
  let removed = 0;
  for (const n of names) {
    const p = safePath(n);
    if (!p || known.has(n)) continue;
    // frisch hochgeladen, Eintrag evtl. noch nicht gespeichert
    const ts = await stat(p).then((s) => s.mtimeMs).catch(() => now);
    if (now - ts < 60 * 60 * 1000) continue;
    await unlink(p).catch(() => {});
    removed++;
  }
  return removed;
}
