-- Meister an der Baustelle (Farbe vom Meister), Meister einteilbar ja/nein, "Meine Einteilung" pro Mitarbeiter
ALTER TABLE "Employee" ADD COLUMN "assignable" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employee" ADD COLUMN "color" TEXT;
ALTER TABLE "Employee" ADD COLUMN "showMyPlanning" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Site" ADD COLUMN "managerId" TEXT REFERENCES "Employee" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Site_managerId_idx" ON "Site"("managerId");
