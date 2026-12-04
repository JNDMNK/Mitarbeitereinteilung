-- Raum Verteilerbau: zeigt die Verteilungen des Tages in der Planung (für alle sichtbar)
ALTER TABLE "Vehicle" ADD COLUMN "showDistributions" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Vehicle" SET "showDistributions" = true WHERE "kind" = 'ROOM' AND lower("name") LIKE '%verteiler%';
