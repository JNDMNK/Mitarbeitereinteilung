-- Wochenende und Feiertage getrennt ausblendbar; bisherige Einstellung galt für beides
ALTER TABLE "User" ADD COLUMN "hideHolidays" BOOLEAN NOT NULL DEFAULT false;
UPDATE "User" SET "hideHolidays" = "hideWeekends";
