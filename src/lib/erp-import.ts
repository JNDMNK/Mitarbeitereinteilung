// Import von Projekten/Baustellen aus dem ERP (z. B. STREIT V.1 „Projekte-Suche“ als PDF oder CSV).
// Reine Logik ohne Abhängigkeiten – PDF-Text kommt mit Position (x/y) herein.

/** Textstück aus dem PDF (Koordinaten in PDF-Punkten, y wächst nach oben) */
export type PdfItem = { str: string; x: number; y: number; w: number };

/** eine Zeile der ERP-Liste */
export type ErpRow = {
  orderNumber: string;
  title: string;
  lastName: string;
  firstName: string;
  siteCity: string;
  siteStreet: string;
  orderState: string;
  state: string;
  handler: string;
  custCity: string;
  custZip: string;
  custStreet: string;
};
type Field = keyof ErpRow;

/** Spaltenüberschrift (vereinfacht) -> Feld. "status" kommt zweimal vor: erst Kürzel (AB), dann Text (storniert …) */
const HEADER_FIELDS: Record<string, Field | "status"> = {
  projektnr: "orderNumber",
  projektnummer: "orderNumber",
  projekt: "orderNumber",
  projektbez: "title",
  projektbezeichnung: "title",
  bezeichnung: "title",
  nachname: "lastName",
  kunde: "lastName",
  vorname: "firstName",
  baustellenort: "siteCity",
  baustellenstrasse: "siteStreet",
  nakastatus: "orderState",
  status: "status",
  name: "handler",
  sachbearbeitername: "handler",
  ort: "custCity",
  plz: "custZip",
  strasse: "custStreet",
};

export function headerKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/[^a-z]/g, "");
}

/** Überschriften der Reihe nach Feldern zuordnen (zweites "Status" = Text-Status) */
function fieldsFor(labels: string[]): (Field | null)[] {
  let statusSeen = 0;
  return labels.map((l) => {
    const f = HEADER_FIELDS[headerKey(l)];
    if (f === "status") return statusSeen++ === 0 ? null : "state";
    return f ?? null;
  });
}

const emptyRow = (): ErpRow => ({
  orderNumber: "",
  title: "",
  lastName: "",
  firstName: "",
  siteCity: "",
  siteStreet: "",
  orderState: "",
  state: "",
  handler: "",
  custCity: "",
  custZip: "",
  custStreet: "",
});

/** umgebrochene Zellzeilen zusammenfügen: mitten im Wort umgebrochen (Kleinbuchstabe folgt) -> ohne Leerzeichen */
export function joinLines(lines: string[]): string {
  let out = "";
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (!out) out = l;
    else if (/-$/.test(out) || /^-/.test(l)) out += l;
    // einzelne Restbuchstaben ("Reichertshofe" / "n") und abgetrenntes "Str." ("…-St" / "r. 24")
    else if (/[A-Za-zÄÖÜäöüß]$/.test(out) && /^[a-zäöüß]{1,3}$/.test(l)) out += l;
    else if (/St$/.test(out) && /^r\./.test(l)) out += l;
    else if (/[A-Za-zÄÖÜäöüß]$/.test(out) && /^[a-zäöüß]{2,}(?=[\s,;/-]|$)/.test(l) && !/^[^\s]*\./.test(l) && !/^(und|von|vom|der|die|das|an|am|im|in|bei|zum|zur)\b/.test(l)) out += l;
    else out += " " + l;
  }
  return out.replace(/(\S) -(?=[A-ZÄÖÜ])/g, "$1-").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/**
 * Tabelle einer PDF-Seite lesen. Erkennt die Kopfzeile an "Projekt-Nr", die Zeilen an der
 * laufenden Nummer ganz links und die Spalten an den linken Kanten der Zellen.
 */
export function parsePdfPage(items: PdfItem[]): ErpRow[] {
  const all = items.filter((i) => i.str.trim());
  const anchorHead = all.find((i) => headerKey(i.str) === "projektnr" || headerKey(i.str) === "projektnummer");
  if (!anchorHead) return [];
  const headY = anchorHead.y;

  // Kopfzeile (ggf. zweizeilig: "Baustellen-O" / "rt")
  const head = all.filter((i) => i.y <= headY + 8 && i.y >= headY - 8).sort((a, b) => a.x - b.x);
  const topY = Math.max(...head.map((h) => h.y));
  const tops = head.filter((h) => near(h.y, topY, 1.5) || near(h.y, headY, 1.5));
  const labels = tops.map((t) => ({ x: t.x, text: t.str.trim() }));
  for (const h of head) {
    if (tops.includes(h)) continue;
    const owner = [...labels].reverse().find((l) => l.x <= h.x + 1);
    if (owner) owner.text = owner.text.endsWith("-") ? owner.text.slice(0, -1) + h.str.trim() : owner.text + h.str.trim();
  }
  labels.sort((a, b) => a.x - b.x);
  const headBottom = Math.min(...head.map((h) => h.y));

  // Fußzeile ("(c) Copyright …", "Seite 1/8") nicht mitnehmen
  const footer = all.filter((i) => /copyright|^seite \d+\s*\/\s*\d+$/i.test(i.str.trim()));
  const footY = footer.length ? Math.max(...footer.map((f) => f.y)) + 4 : -Infinity;
  const body = all.filter((i) => i.y < headBottom - 2 && i.y > footY);
  if (body.length === 0) return [];

  // laufende Nummer ganz links = Zeilenanfang
  const minX = Math.min(...body.map((i) => i.x));
  const firstLabelX = labels[0]?.x ?? Infinity;
  const anchors = body.filter((i) => i.x <= minX + 3 && i.x < firstLabelX && /^\d+$/.test(i.str.trim())).sort((a, b) => b.y - a.y);
  if (anchors.length === 0) return [];

  // Spaltenanfänge: häufige linke Kanten der Zellen; je Überschrift die nächste links davon
  const counts = new Map<number, number>();
  for (const i of body) {
    if (anchors.includes(i)) continue;
    const k = Math.round(i.x);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const minCount = anchors.length < 5 ? 1 : Math.min(3, Math.ceil(anchors.length * 0.1));
  const edges = [...counts.entries()].filter(([, n]) => n >= minCount).map(([x]) => x).sort((a, b) => a - b);
  const starts: number[] = [];
  for (const l of labels) {
    const prev = starts.length ? starts[starts.length - 1] : -Infinity;
    const cand = [...edges].reverse().find((e) => e <= l.x + 1 && e > prev + 1);
    starts.push(cand ?? Math.max(prev + 2, l.x - 3));
  }
  const fields = fieldsFor(labels.map((l) => l.text));
  // Text, der in die nächste Spalte hineinläuft ("…Batteriespeicher AB"), an der Spaltengrenze trennen
  const pieces = body.flatMap((i) => splitAtColumns(i, starts));
  const columnOf = (x: number) => {
    let c = -1;
    for (let i = 0; i < starts.length; i++) if (x >= starts[i] - 1) c = i;
    return c;
  };

  const rows: ErpRow[] = [];
  anchors.forEach((a, n) => {
    const upper = a.y + 2;
    const lower = n + 1 < anchors.length ? anchors[n + 1].y + 2 : -Infinity;
    const cells = new Map<number, PdfItem[]>();
    for (const i of pieces) {
      if ((i.x === a.x && i.y === a.y && i.str === a.str) || i.y > upper || i.y <= lower) continue;
      const c = columnOf(i.x);
      if (c < 0) continue;
      const list = cells.get(c) ?? [];
      list.push(i);
      cells.set(c, list);
    }
    const row = emptyRow();
    cells.forEach((list, c) => {
      const f = fields[c];
      if (!f) return;
      // Zeilen innerhalb der Zelle (oben nach unten), Stücke einer Zeile nach x
      list.sort((p, q) => q.y - p.y || p.x - q.x);
      const lines: string[] = [];
      let lineY = NaN;
      let lastEnd = -Infinity;
      for (const it of list) {
        if (Number.isNaN(lineY) || !near(it.y, lineY, 1.5)) {
          lines.push(it.str);
          lineY = it.y;
        } else {
          lines[lines.length - 1] += (it.x - lastEnd > 1 ? " " : "") + it.str;
        }
        lastEnd = it.x + it.w;
      }
      row[f] = joinLines(lines);
    });
    if (row.orderNumber) rows.push(row);
  });
  return rows;
}

/** Textstück an Spaltengrenzen teilen (an einem Leerzeichen nahe der geschätzten Grenze) */
export function splitAtColumns(item: PdfItem, starts: number[]): PdfItem[] {
  const len = item.str.length;
  if (len < 2 || item.w <= 0) return [item];
  const boundary = starts.find((st) => st > item.x + 2 && st < item.x + item.w - 2);
  if (boundary === undefined) return [item];
  const perChar = item.w / len;
  const idx = Math.round((boundary - item.x) / perChar);
  let cutAt = -1;
  for (let d = 0; d <= 4 && cutAt < 0; d++) {
    if (item.str[idx - d] === " ") cutAt = idx - d;
    else if (item.str[idx + d] === " ") cutAt = idx + d;
  }
  if (cutAt <= 0 || cutAt >= len - 1) return [item];
  const head = item.str.slice(0, cutAt);
  const tail = item.str.slice(cutAt + 1);
  const tailX = item.x + (cutAt + 1) * perChar;
  // Rest liegt evtl. noch über weitere Grenzen
  return [
    { str: head, x: item.x, y: item.y, w: cutAt * perChar },
    ...splitAtColumns({ str: tail, x: Math.max(tailX, boundary), y: item.y, w: item.w - (cutAt + 1) * perChar }, starts),
  ];
}

// --- CSV ------------------------------------------------------------------

function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** CSV/Excel-Export (Trennzeichen ; , oder Tab) mit Überschriften wie in der ERP-Liste */
export function parseCsv(text: string): ErpRow[] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const table = splitCsv(clean, sep);
  const headerIdx = table.findIndex((r) => r.some((c) => ["projektnr", "projektnummer"].includes(headerKey(c))));
  if (headerIdx < 0) return [];
  const fields = fieldsFor(table[headerIdx]);
  return table
    .slice(headerIdx + 1)
    .map((cells) => {
      const row = emptyRow();
      cells.forEach((c, i) => {
        const f = fields[i];
        if (f && !row[f]) row[f] = c.replace(/\s+/g, " ").trim();
      });
      return row;
    })
    .filter((r) => r.orderNumber);
}

// --- Abbildung auf Baustellen ---------------------------------------------

export type ImportCandidate = {
  orderNumber: string;
  name: string;
  address: string | null;
  customer: string | null;
  /** Sachbearbeiter laut ERP */
  handler: string | null;
  /** storniert / abgeschlossen laut ERP */
  closed: boolean;
};

/** vom ERP abgeschnittene Enden ("…, FRE 60%,", "GmbH &", "Brigitte und") säubern */
const tidy = (s: string) => s.replace(/(\s+(und|u\.|\+|&))+$/i, "").replace(/[\s,;&+/-]+$/, "").trim();
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s);
const normStreet = (s: string) => headerKey(s).replace(/strasse$|str$/, "");

export function normOrderNumber(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, "").toLowerCase();
}

export function toCandidate(r: ErpRow): ImportCandidate {
  const customer = tidy([r.lastName, r.firstName].filter(Boolean).join(" "));
  const city = r.siteCity.replace(/\s*,\s*/g, ", ").trim();
  // PLZ nur übernehmen, wenn die Kundenadresse die Baustellenadresse ist
  const zipMatch = r.custZip.match(/\b\d{5}\b/) ?? r.custCity.match(/\b\d{5}\b/);
  const sameStreet = r.custStreet && r.siteStreet && normStreet(r.custStreet).startsWith(normStreet(r.siteStreet).slice(0, 8));
  const zip = zipMatch && sameStreet ? zipMatch[0] : "";
  const place = [zip, city].filter(Boolean).join(" ");
  const address = [r.siteStreet, place].filter(Boolean).join(", ");
  const title = tidy(r.title) || [customer, city].filter(Boolean).join(", ") || r.orderNumber;
  return {
    orderNumber: cut(r.orderNumber.trim(), 50),
    name: cut(title, 100),
    address: address ? cut(address, 200) : null,
    customer: customer ? cut(customer, 100) : null,
    handler: r.handler.trim() || null,
    closed: /storn|abgeschl|abg\b|abgebr|abgelehnt|nicht erhalt/i.test(`${r.orderState} ${r.state}`),
  };
}

/** doppelte Projekt-Nummern in der Datei: erste gewinnt */
export function uniqueCandidates(rows: ErpRow[]): ImportCandidate[] {
  const seen = new Set<string>();
  const out: ImportCandidate[] = [];
  for (const r of rows) {
    const c = toCandidate(r);
    const k = normOrderNumber(c.orderNumber);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

// --- Abgleich mit vorhandenen Baustellen ------------------------------------

export type SiteChangeField = "name" | "address" | "customer" | "done";
export type SiteChange = { field: SiteChangeField; from: string | null; to: string };

const normText = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9äöüß]/g, "");
/** Adresse ohne PLZ und Schreibweise „Straße/Str.“ – sonst gelten nur echte Änderungen */
const normAddress = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/\b\d{5}\b/g, "")
    .replace(/stra(ß|ss)e\b|str\./g, "str")
    .replace(/[^a-z0-9äöüß]/g, "");

/** ERP-Adresse ohne PLZ, gleicher Ort wie bisher → bekannte PLZ behalten */
function keepZip(to: string, from: string | null): string {
  const old = from?.match(/\b(\d{5})\s+([^,]+)$/);
  if (!old || /\b\d{5}\b/.test(to)) return to;
  const city = old[2].trim();
  return to.endsWith(`, ${city}`) ? `${to.slice(0, -city.length)}${old[1]} ${city}` : to;
}

/** Was weicht im ERP von der vorhandenen Baustelle ab? (leere ERP-Werte überschreiben nichts) */
export function siteChanges(c: ImportCandidate, s: { name: string; address: string | null; customer: string | null; status: string }): SiteChange[] {
  const out: SiteChange[] = [];
  // abgeschnittener ERP-Name („…“), der zum vorhandenen passt, ist keine Änderung
  const erpName = c.name.endsWith("…") ? c.name.slice(0, -1) : c.name;
  if (erpName && !normText(s.name).startsWith(normText(erpName)) && normText(erpName) !== normText(s.name)) out.push({ field: "name", from: s.name, to: c.name });
  if (c.address && normAddress(c.address) !== normAddress(s.address)) out.push({ field: "address", from: s.address, to: keepZip(c.address, s.address) });
  if (c.customer && normText(c.customer) !== normText(s.customer)) out.push({ field: "customer", from: s.customer, to: c.customer });
  if (c.closed && s.status !== "DONE") out.push({ field: "done", from: s.status, to: "DONE" });
  return out;
}
