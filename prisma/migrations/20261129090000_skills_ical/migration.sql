-- Führerscheine/Zusatzqualifikationen, benötigter Führerschein am Fahrzeug, Kalender-Abo
ALTER TABLE "Employee" ADD COLUMN "skills" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Vehicle" ADD COLUMN "requiredLicense" TEXT;
ALTER TABLE "User" ADD COLUMN "icalToken" TEXT;
CREATE UNIQUE INDEX "User_icalToken_key" ON "User"("icalToken");
