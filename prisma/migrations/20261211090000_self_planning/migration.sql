-- Mitarbeiter darf eigene Einteilung (Baustellen auf dem eigenen Fahrzeug) anpassen
ALTER TABLE "User" ADD COLUMN "selfPlanning" BOOLEAN NOT NULL DEFAULT false;
