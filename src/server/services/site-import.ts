import "server-only";
import { z } from "zod";
import { normOrderNumber, parseCsv, parsePdfPage, siteChanges, uniqueCandidates, type ErpRow, type ImportCandidate, type PdfItem, type SiteChange } from "@/lib/erp-import";
import { siteUpdateSchema } from "@/lib/masterdata-schemas";
import { updateSite } from "./masterdata/sites";
import { SITE_STATUSES } from "@/lib/constants";
import { audit } from "../audit";
import { db } from "../db";
import { ApiError, badRequest } from "../errors";
import { publishChange } from "../events";

export const IMPORT_MAX_BYTES = 9 * 1024 * 1024;
const MAX_PAGES = 60;
const MAX_ROWS = 2000;

/** Text mit Position aus allen Seiten eines PDFs */
async function pdfItems(data: Uint8Array): Promise<PdfItem[][]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Worker im selben Prozess (kein separater Thread nötig, nur Text wird gelesen)
  const g = globalThis as { pdfjsWorker?: unknown };
  // @ts-expect-error -- Worker-Modul hat keine Typen
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    if (doc.numPages > MAX_PAGES) throw badRequest(`Die Datei hat mehr als ${MAX_PAGES} Seiten.`);
    const pages: PdfItem[][] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      pages.push(
        tc.items.flatMap((i) => ("str" in i && i.str ? [{ str: i.str, x: i.transform[4] as number, y: i.transform[5] as number, w: i.width }] : [])),
      );
      page.cleanup();
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

function decodeText(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    // ältere Exporte aus Windows-Programmen
    return new TextDecoder("windows-1252").decode(data);
  }
}

/** ERP-Liste (PDF oder CSV) lesen */
export async function readErpFile(name: string, data: Uint8Array): Promise<ErpRow[]> {
  if (data.byteLength === 0) throw badRequest("Die Datei ist leer.");
  if (data.byteLength > IMPORT_MAX_BYTES) throw badRequest("Die Datei darf höchstens 9 MB groß sein.");
  const isPdf = String.fromCharCode(...data.slice(0, 5)) === "%PDF-";
  let rows: ErpRow[];
  if (isPdf) {
    let pages: PdfItem[][];
    try {
      pages = await pdfItems(data);
    } catch (err) {
      if ((err as { status?: number }).status) throw err;
      throw badRequest("Das PDF konnte nicht gelesen werden.");
    }
    rows = pages.flatMap(parsePdfPage);
    if (rows.length === 0)
      throw badRequest("Im PDF wurde keine Projektliste erkannt. Erwartet wird die Liste „Projekte-Suche“ mit der Spalte „Projekt-Nr“ (kein eingescanntes PDF).");
  } else if (/\.(csv|txt)$/i.test(name) || !data.slice(0, 1000).some((b) => b === 0)) {
    rows = parseCsv(decodeText(data));
    if (rows.length === 0) throw badRequest("In der Datei wurde keine Spalte „Projekt-Nr“ gefunden.");
  } else {
    throw badRequest("Bitte die Projektliste als PDF oder CSV hochladen.");
  }
  if (rows.length > MAX_ROWS) throw badRequest(`Höchstens ${MAX_ROWS} Projekte auf einmal.`);
  return rows;
}

export type PreviewRow = ImportCandidate & {
  /** new = neu, exists = Projekt-Nr. schon vorhanden, similar = gleicher Name ohne passende Nummer */
  match: "new" | "exists" | "similar";
  existingName: string | null;
  existingActive: boolean | null;
  /** vorgeschlagener Meister (Sachbearbeiter = Meister) */
  managerId: string | null;
  /** vorhandene Baustelle (gleiche Projekt-Nr.): Abweichungen zum ERP */
  siteId: string | null;
  siteVersion: number | null;
  changes: SiteChange[];
};

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]/g, "");

export async function previewImport(rows: ErpRow[]): Promise<PreviewRow[]> {
  const [sites, managers] = await Promise.all([
    db.site.findMany({ select: { id: true, version: true, name: true, orderNumber: true, active: true, address: true, customer: true, status: true } }),
    db.employee.findMany({ where: { active: true, qualification: "MEISTER" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const byNumber = new Map(sites.filter((s) => s.orderNumber).map((s) => [normOrderNumber(s.orderNumber), s]));
  const byName = new Map(sites.map((s) => [normName(s.name), s]));
  const managerByName = new Map(managers.flatMap((m) => [[normName(`${m.firstName} ${m.lastName}`), m.id], [normName(`${m.lastName} ${m.firstName}`), m.id]]));
  return uniqueCandidates(rows).map((c) => {
    const ex = byNumber.get(normOrderNumber(c.orderNumber));
    const similar = ex ? null : byName.get(normName(c.name));
    return {
      ...c,
      match: ex ? "exists" : similar ? "similar" : "new",
      existingName: (ex ?? similar)?.name ?? null,
      existingActive: (ex ?? similar)?.active ?? null,
      managerId: c.handler ? (managerByName.get(normName(c.handler)) ?? null) : null,
      siteId: ex?.id ?? null,
      siteVersion: ex?.version ?? null,
      changes: ex ? siteChanges(c, ex) : [],
    };
  });
}

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const siteImportSchema = z.object({
  status: z.enum(SITE_STATUSES).default("PLANNED"),
  sites: z
    .array(
      z.object({
        orderNumber: z.string().trim().min(1).max(50),
        name: z.string().trim().min(1, "Jede Baustelle braucht einen Namen.").max(100),
        address: opt(200),
        customer: opt(100),
        managerId: z.string().max(64).nullish().transform((v) => v || null),
      }),
    )
    .min(1, "Bitte mindestens eine Baustelle auswählen.")
    .max(MAX_ROWS),
});

const DEFAULT_COLOR = "#2563eb";

/** gewählte Baustellen anlegen – bereits vorhandene Projekt-Nummern werden übersprungen */
export async function importSites(actorId: string, input: z.infer<typeof siteImportSchema>) {
  const result = await db.$transaction(async (tx) => {
    const existing = new Set(
      (await tx.site.findMany({ where: { orderNumber: { not: null } }, select: { orderNumber: true } })).map((s) => normOrderNumber(s.orderNumber)),
    );
    const managerIds = [...new Set(input.sites.map((s) => s.managerId).filter(Boolean) as string[])];
    const managers = new Map(
      (await tx.employee.findMany({ where: { id: { in: managerIds }, active: true, qualification: "MEISTER" }, select: { id: true, color: true } })).map((m) => [m.id, m]),
    );
    const created: string[] = [];
    let skipped = 0;
    for (const s of input.sites) {
      const key = normOrderNumber(s.orderNumber);
      if (existing.has(key)) {
        skipped++;
        continue;
      }
      existing.add(key);
      const manager = s.managerId ? managers.get(s.managerId) : undefined;
      const site = await tx.site.create({
        data: {
          name: s.name,
          address: s.address,
          customer: s.customer,
          orderNumber: s.orderNumber,
          status: input.status,
          managerId: manager?.id ?? null,
          color: manager?.color ?? DEFAULT_COLOR,
        },
      });
      await audit(tx, { userId: actorId, action: "site.create", entityType: "Site", entityId: site.id, summary: `Baustelle "${site.name}" angelegt (ERP-Import, Projekt-Nr. ${s.orderNumber})` });
      created.push(site.id);
    }
    return { created: created.length, skipped };
  });
  if (result.created > 0) publishChange({ scope: "masterdata", userId: actorId });
  return result;
}

export const siteSyncSchema = z.object({
  updates: z
    .array(
      z.object({
        siteId: z.string().min(1).max(64),
        version: z.number().int().positive(),
        name: z.string().trim().min(1).max(100).optional(),
        address: z.string().trim().min(1).max(200).optional(),
        customer: z.string().trim().min(1).max(100).optional(),
        done: z.literal(true).optional(),
      }),
    )
    .min(1, "Bitte mindestens eine Änderung auswählen.")
    .max(MAX_ROWS),
});

/** gewählte Abweichungen aus dem ERP in vorhandene Baustellen übernehmen (einzeln, Fehler blockieren die anderen nicht) */
export async function syncSites(actorId: string, input: z.infer<typeof siteSyncSchema>) {
  let updated = 0;
  const failed: { siteId: string; message: string }[] = [];
  for (const u of input.updates) {
    const { siteId, version, done, ...fields } = u;
    try {
      await updateSite(actorId, siteId, siteUpdateSchema.parse({ version, ...fields, ...(done ? { status: "DONE" } : {}) }));
      updated++;
    } catch (err) {
      failed.push({ siteId, message: err instanceof ApiError ? err.message : "Speichern fehlgeschlagen." });
    }
  }
  return { updated, failed };
}
