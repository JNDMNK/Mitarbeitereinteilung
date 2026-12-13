-- Selbst eingetragene Einsätze markieren, „Vom Team geändert“ gesehen
ALTER TABLE "SiteAssignment" ADD COLUMN "selfPlanned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "teamChangesSeenAt" DATETIME;

-- Fahrzeug-Fristen: tägliche Erinnerung (bei eingeschaltetem Push gleich mit aktivieren)
ALTER TABLE "AppSettings" ADD COLUMN "lastVehicleDuePush" TEXT;
UPDATE "AppSettings" SET "pushTypes" = CASE WHEN "pushTypes" = '' THEN 'vehicle' ELSE "pushTypes" || ',vehicle' END WHERE instr("pushTypes", 'vehicle') = 0;
