import { describe, expect, it } from "vitest";
import { joinLines, parseCsv, parsePdfPage, siteChanges, splitAtColumns, toCandidate, uniqueCandidates, type PdfItem } from "@/lib/erp-import";

// Ausschnitt im Aufbau der STREIT-Liste „Projekte-Suche“ (Koordinaten wie im echten PDF)
const head = (x: number, str: string, y = 490): PdfItem => ({ str, x, y, w: str.length * 2.3 });
const cell = (x: number, y: number, str: string, w = str.length * 2.3): PdfItem => ({ str, x, y, w });
const page: PdfItem[] = [
  cell(38, 551, "Projekte-Suche"),
  head(49, "Projekt-Nr"),
  head(119, "ProjektBez"),
  head(186, "Sta-", 493),
  head(187, "tus", 487),
  head(206, "Nachname"),
  head(241, "Vorname"),
  head(263, "Baustellen-O", 493),
  head(275, "rt", 487),
  head(296, "Baustellen-Straße"),
  head(341, "Naka-Statu", 493),
  head(351, "s", 487),
  head(496, "Phase"),
  head(533, "Status"),
  head(611, "Name"),
  head(647, "Ort"),
  head(665, "PLZ"),
  head(685, "Straße"),
  // Zeile 1
  cell(37, 477, "1"),
  cell(45, 477, "000008"),
  cell(78, 477, "Austausch Beleuchtung Werkstatt"),
  cell(186, 477, "AB"),
  cell(197, 477, "Autohaus Hofmann"),
  cell(197, 471, "GmbH"),
  cell(263, 477, "Abensberg"),
  cell(293, 477, "Werkstr. 13"),
  cell(341, 477, "Im Auftrag"),
  cell(488, 477, "Bearbeitungs"),
  cell(518, 477, "Auftrag erhalten"),
  cell(597, 477, "Harald Weber"),
  cell(639, 477, "Abensberg 93326"),
  cell(678, 477, "Werkstr. 13"),
  // Zeile 2: Bezeichnung läuft in die Status-Spalte, Ort umgebrochen, storniert
  cell(37, 458, "2"),
  cell(45, 458, "000672"),
  cell(78, 458, "LZ249 PV-Anlage mit 13,16 kWp mit Batteriespeicher AB", 114),
  cell(197, 458, "Riesberg"),
  cell(241, 458, "Zita"),
  cell(263, 458, "Reichertshofe"),
  cell(263, 452, "n"),
  cell(293, 458, "Feierabendm"),
  cell(293, 452, "ühle 2"),
  cell(341, 458, "Auftrag abg"),
  cell(488, 458, "Bearbeitungs"),
  cell(518, 458, "storniert"),
  cell(597, 458, "Lukas von Le Suire"),
  cell(639, 458, "Pfaffenhof"),
  cell(639, 452, "en"),
  cell(665, 458, "85276"),
  cell(678, 458, "Draht 22a"),
  // Zeile 3: weitere Zeilen, damit die Spalten sicher erkannt werden
  ...[3, 4, 5].flatMap((n) => [
    cell(37, 458 - n * 15, String(n)),
    cell(45, 458 - n * 15, `00010${n}`),
    cell(78, 458 - n * 15, `Projekt ${n}`),
    cell(186, 458 - n * 15, "AB"),
    cell(197, 458 - n * 15, "Kunde"),
    cell(241, 458 - n * 15, "Vor"),
    cell(263, 458 - n * 15, "Wolnzach"),
    cell(293, 458 - n * 15, "Weg 1"),
    cell(341, 458 - n * 15, "Im Auftrag"),
    cell(488, 458 - n * 15, "Bearbeitungs"),
    cell(518, 458 - n * 15, "Auftrag erhalten"),
    cell(597, 458 - n * 15, "Max Müller"),
    cell(639, 458 - n * 15, "Wolnzach"),
    cell(665, 458 - n * 15, "85283"),
    cell(678, 458 - n * 15, "Weg 1"),
  ]),
  cell(38, 36, "(c) Copyright by STREIT Software GmbH"),
  cell(770, 34, "Seite 1/8"),
];

describe("ERP-Import (PDF)", () => {
  const rows = parsePdfPage(page);

  it("erkennt Zeilen und Spalten", () => {
    expect(rows.map((r) => r.orderNumber)).toEqual(["000008", "000672", "000103", "000104", "000105"]);
    expect(rows[0]).toMatchObject({ title: "Austausch Beleuchtung Werkstatt", lastName: "Autohaus Hofmann GmbH", siteCity: "Abensberg", siteStreet: "Werkstr. 13", handler: "Harald Weber" });
  });

  it("trennt übergelaufenen Text und fügt umgebrochene Wörter zusammen", () => {
    expect(rows[1].title).toBe("LZ249 PV-Anlage mit 13,16 kWp mit Batteriespeicher");
    expect(rows[1].siteCity).toBe("Reichertshofen");
    expect(rows[1].siteStreet).toBe("Feierabendmühle 2");
    expect(rows[1].state).toBe("storniert");
  });

  it("macht daraus Baustellen", () => {
    const [a, b] = uniqueCandidates(rows);
    // PLZ nur, wenn Kundenadresse = Baustellenadresse
    expect(a).toMatchObject({ orderNumber: "000008", name: "Austausch Beleuchtung Werkstatt", address: "Werkstr. 13, 93326 Abensberg", customer: "Autohaus Hofmann GmbH", closed: false });
    expect(b).toMatchObject({ address: "Feierabendmühle 2, Reichertshofen", customer: "Riesberg Zita", closed: true });
  });

  it("ohne Projektliste: nichts", () => {
    expect(parsePdfPage([cell(10, 10, "Rechnung"), cell(10, 20, "1")])).toEqual([]);
  });
});

describe("ERP-Import (Hilfen)", () => {
  it("Zeilen zusammenfügen", () => {
    expect(joinLines(["Wolnzach-Ni", "ederlauterbach"])).toBe("Wolnzach-Niederlauterbach");
    expect(joinLines(["Autohaus Hofmann", "GmbH"])).toBe("Autohaus Hofmann GmbH");
    expect(joinLines(["Pfaffenhofen", "a d Ilm"])).toBe("Pfaffenhofen a d Ilm");
    expect(joinLines(["Dr. Judith Habazettl", "u. Prof. Dr. Anton"])).toBe("Dr. Judith Habazettl u. Prof. Dr. Anton");
    expect(joinLines(["Bürgermeister-Hagl-St", "r. 24"])).toBe("Bürgermeister-Hagl-Str. 24");
    expect(joinLines(["Pfaffenhofen-", "Niederscheyern"])).toBe("Pfaffenhofen-Niederscheyern");
    expect(joinLines(["Ingolstadt ,", "Donau"])).toBe("Ingolstadt, Donau");
  });

  it("teilt Text an Spaltengrenzen", () => {
    const parts = splitAtColumns({ str: "Elisabeth Geißlinger Pfaffenhof", x: 597, y: 1, w: 31 * 2.1 }, [564, 597, 639, 665]);
    expect(parts.map((p) => p.str)).toEqual(["Elisabeth Geißlinger", "Pfaffenhof"]);
  });

  it("säubert abgeschnittene Enden", () => {
    const base = { orderNumber: "1", lastName: "Zandl Brigitte", firstName: "und", siteCity: "", siteStreet: "", orderState: "", state: "", handler: "", custCity: "", custZip: "", custStreet: "" };
    expect(toCandidate({ ...base, title: "PV-Anlage, FRE 60%," })).toMatchObject({ name: "PV-Anlage, FRE 60%", customer: "Zandl Brigitte" });
    expect(toCandidate({ ...base, title: "" }).name).toBe("Zandl Brigitte");
  });
});

describe("ERP-Import (CSV)", () => {
  it("liest Semikolon-CSV mit Überschriften und doppelten Nummern", () => {
    const csv = '﻿Projekt-Nr;ProjektBez;Status;Nachname;Vorname;Baustellen-Ort;Baustellen-Straße;Naka-Status;Status;Name\r\n' +
      '000008;"Austausch; Beleuchtung";AB;Hofmann GmbH;;Abensberg;Werkstr. 13;Im Auftrag;Auftrag erhalten;Harald Weber\r\n' +
      '000008;Doppelt;AB;X;;Y;Z;Im Auftrag;;\r\n' +
      '000009;Storno;AB;Y;;Wolnzach;Weg 1;Auftrag abg;storniert;\r\n';
    const c = uniqueCandidates(parseCsv(csv));
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ orderNumber: "000008", name: "Austausch; Beleuchtung", address: "Werkstr. 13, Abensberg", handler: "Harald Weber", closed: false });
    expect(c[1].closed).toBe(true);
  });
});

describe("siteChanges (Abgleich mit vorhandener Baustelle)", () => {
  const cand = { orderNumber: "000123", name: "Neubau Halle", address: "Hauptstr. 5, Pfaffenhofen", customer: "Meier GmbH", handler: null, closed: false };
  const site = { name: "Neubau Halle", address: "Hauptstraße 5, 85276 Pfaffenhofen", customer: "Meier GmbH", status: "ACTIVE" };
  it("gleiche Daten (PLZ/Straße-Schreibweise egal) → keine Änderung", () => {
    expect(siteChanges(cand, site)).toEqual([]);
  });
  it("erkennt neue Adresse, Kunde und Abschluss", () => {
    const ch = siteChanges({ ...cand, address: "Bahnhofstr. 1, Wolnzach", customer: "Meier & Sohn GmbH", closed: true }, site);
    expect(ch.map((c) => c.field)).toEqual(["address", "customer", "done"]);
    expect(ch[0]).toMatchObject({ from: site.address, to: "Bahnhofstr. 1, Wolnzach" });
  });
  it("gleicher Ort: bekannte PLZ bleibt erhalten", () => {
    expect(siteChanges({ ...cand, address: "Hauptstr. 7, Pfaffenhofen" }, site)[0].to).toBe("Hauptstr. 7, 85276 Pfaffenhofen");
  });
  it("leere ERP-Werte und abgeschnittene Namen überschreiben nichts", () => {
    expect(siteChanges({ ...cand, address: null, customer: null, name: "Neubau Ha…" }, site)).toEqual([]);
  });
  it("anderer Name wird gemeldet, abgeschlossene Baustelle nicht erneut", () => {
    expect(siteChanges({ ...cand, name: "Umbau Halle 2", closed: true }, { ...site, status: "DONE" }).map((c) => c.field)).toEqual(["name"]);
  });
});
