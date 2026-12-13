@AGENTS.md

## Versionsnummern (bei jedem Update pflegen)

Die Version steht in `package.json` (`"version"`, auch in `package-lock.json` oben) und wird in der App angezeigt.
Bei **jedem** Commit mit App-Änderungen die Version passend zur Stärke des Eingriffs erhöhen und oben in
`CHANGELOG.md` einen Abschnitt `## X.Y.Z – TT.MM.JJJJ` mit kurzen, deutschen Stichpunkten für Anwender ergänzen:

- **KLEIN** `1.0.0 → 1.0.1`: Fehlerbehebung, Feinschliff, kleine Ergänzung ohne neue Datenbank-Spalten
- **MITTEL** `1.0.3 → 1.1.0`: neue Funktion oder Datenbank-Migration (KLEIN wird auf 0 gesetzt)
- **GROSS** `1.4.2 → 2.0.0`: großes Release / grundlegende Umstellung (MITTEL und KLEIN auf 0)

Reine Doku-/CI-Änderungen ohne App-Code: keine neue Version. Die Versionsnummer in der Zusammenfassung an den
Benutzer nennen.
