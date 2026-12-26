# Änderungen

Versionsnummern: **GROSS.MITTEL.KLEIN**

- **KLEIN** (z. B. 1.0.0 → 1.0.1): kleines Update – Fehlerbehebung, Feinschliff, kleine Ergänzung
- **MITTEL** (z. B. 1.0.3 → 1.1.0): größere Änderung – neue Funktion, Datenbank-Erweiterung
- **GROSS** (z. B. 1.4.2 → 2.0.0): großes Release – grundlegende Umstellung

Neueste Version oben. Die Einträge erscheinen bei einem verfügbaren Update unter *Einstellungen → System*.

## 1.3.1 – 26.12.2026

- Dunkelmodus: Firmenlogo bleibt auf weißer Fläche, damit es gut lesbar ist (Kopfzeile und Anmeldung)

## 1.3.0 – 26.12.2026

- Neu: Dunkelmodus. Unter *Mein Konto → Ansicht → Darstellung* wählbar: Automatisch (wie das Gerät), Hell oder Dunkel
- Die Auswahl gilt je Gerät und wird auf dem Gerät gemerkt; Ausdrucke und PDFs bleiben immer hell

## 1.2.7 – 24.12.2026

- Interne Programmiersprache TypeScript auf Version 6 aktualisiert (Version 7 wird von den Prüfwerkzeugen noch nicht unterstützt), keine Änderung an der App

## 1.2.6 – 24.12.2026

- Interne Code-Prüfung (ESLint) auf die neue Hauptversion 10 aktualisiert, keine Änderung an der App

## 1.2.5 – 24.12.2026

- PDF-Import (Auftragsliste): Bibliothek auf die neue Hauptversion (pdfjs-dist 6) aktualisiert, Ergebnis des Imports unverändert

## 1.2.4 – 24.12.2026

- Push-Benachrichtigungen: Bibliothek auf die neue Hauptversion (web-push 4) aktualisiert, Funktion unverändert

## 1.2.3 – 24.12.2026

- Interne Sicherheitswarnungen der Entwicklungswerkzeuge behoben (keine Änderung an der Bedienung, Daten unverändert)

## 1.2.2 – 24.12.2026

- Technische Updates: Next.js 16.5.3, React 19.3.1, Tailwind 4.3.5 und weitere Pakete auf den neuesten Stand gebracht; zwei Hilfspakete (Build-Werkzeuge) mit Sicherheitswarnungen aktualisiert. Keine Änderung an der Bedienung.

## 1.2.1 – 22.12.2026

- Zeichnerin: Neben dem Dateipfad gibt es jetzt einen Button „Kopieren“ (auf der Karte und in den Details), der den Pfad in die Zwischenablage legt.

## 1.2.0 – 22.12.2026

- Neu: Reiter **Zeichnerin**. Meister (und Admins) mit Freigabe legen dort Aufträge für die Zeichnerin an: Projekt-Nummer, was zu tun ist, bis wann, wie wichtig (niedrig bis dringend) und optional der Pfad, wo die Datei gespeichert ist. Die Zeichnerin sieht alle Aufträge, setzt den Status (offen → in Arbeit → erledigt) und kann eine Notiz ergänzen.
- Aufträge werden nie gelöscht, sondern „zurückgezogen“ und können wieder aktiviert werden.
- Freigabe pro Benutzer unter Stammdaten → Benutzer („📐 Zeichner-Aufträge“: Aufträge erteilen oder Zeichnerin).
- Menüleiste (Computer): Verteilerbau und Zeichnerin stehen gemeinsam im Aufklappmenü „Aufträge ▾“. Wer nur einen der beiden sieht, bekommt weiterhin einen normalen Menüpunkt.

## 1.1.0 – 21.12.2026

- Abwesenheiten: Einzelne Tage lassen sich jetzt aus einer Abwesenheit herausnehmen (z. B. ein Arbeitstag mitten im zweiwöchigen Urlaub). Einfach im Kalender auf den Tag tippen → „✂️ Einzelne Tage herausnehmen“. Der Urlaub wird automatisch in zwei Teile geteilt, der Mitarbeiter bekommt eine Push-Nachricht.

## 1.0.3 – 18.12.2026

- Handy: Die Aufklappmenüs in der Planung (Tage, Abteilungen, Meister) und bei Bauzeiten (Meister) ragen nicht mehr
  über den Bildschirmrand, sondern öffnen in voller Breite unter der Leiste; lange Listen lassen sich scrollen
- Druckansicht am Handy: Logo ragt nicht mehr über den Rand

## 1.0.2 – 15.12.2026

- Planung, Ansicht „Zeitleiste“: Die Uhrzeiten-Leiste bleibt beim Herunterscrollen oben stehen, solange Fahrzeuge
  zu sehen sind – auch am Handy beim seitlichen Wischen

## 1.0.1 – 15.12.2026

- Bauzeiten: Im Meister-Filter lassen sich jetzt mehrere Meister gleichzeitig anhaken (auch „ohne Meister“);
  die farbigen Meister-Knöpfe schalten einzeln dazu oder weg

## 1.0.0 – 13.12.2026

- Erste nummerierte Version: Anzeige „Version 1.0.0“ im Benutzer-Menü, unter *Mein Konto* und in der Systemübersicht
- Update-Prüfung zeigt die neue Versionsnummer, die Art des Updates und was neu ist
- Docker-Image zusätzlich mit Versionsnummer als Tag (z. B. `:1.0.0`) für gezieltes Zurückgehen
- Bisheriger Stand: Planung mit Karten/Zeitleiste, Abwesenheiten, Verteilerbau, Nachrichten mit Push,
  „Meine Einteilung“ (offline, eigene Einteilung anpassen), Wochenplan, Fahrzeug-Fristen, ERP-Import mit Abgleich
