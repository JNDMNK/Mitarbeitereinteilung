-- Antworten auf Nachrichten, Baustellen-Infos und -Dateien, Nachrichten-Vorlagen
ALTER TABLE "MessageRecipient" ADD COLUMN "ackAt" DATETIME;
ALTER TABLE "MessageRecipient" ADD COLUMN "reply" TEXT;
ALTER TABLE "MessageRecipient" ADD COLUMN "repliedAt" DATETIME;
ALTER TABLE "Site" ADD COLUMN "contactName" TEXT;
ALTER TABLE "Site" ADD COLUMN "contactPhone" TEXT;
ALTER TABLE "Site" ADD COLUMN "accessNote" TEXT;

CREATE TABLE "SiteFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteFile_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SiteFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SiteFile_storedName_key" ON "SiteFile"("storedName");
CREATE INDEX "SiteFile_siteId_idx" ON "SiteFile"("siteId");

CREATE TABLE "MessageTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Startvorlagen
INSERT INTO "MessageTemplate" ("id", "title", "body", "sortOrder") VALUES
  ('tpl_treffpunkt', 'Treffpunkt Lager', '{datum}: Treffpunkt 6:30 Uhr im Lager.', 1),
  ('tpl_ausfall', 'Baustelle fällt aus', '{datum}: Eure Baustelle fällt aus – bitte im Büro melden.', 2),
  ('tpl_wetter', 'Wetterwarnung', 'Wetterwarnung für {datum}: Bitte an Glätte/Sturm denken und Material sichern.', 3),
  ('tpl_einteilung', 'Einteilung geändert', 'Eure Einteilung für {datum} hat sich geändert – bitte in der App nachsehen.', 4);
