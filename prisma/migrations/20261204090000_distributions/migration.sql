-- Verteilerbau: Verteilungen mit Zeitraum, Fixtermin und Status; Sichtbarkeit pro Benutzer
ALTER TABLE "User" ADD COLUMN "distributionAccess" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Distribution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "orderNumber" TEXT,
    "startDate" TEXT,
    "endDate" TEXT,
    "dueDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "siteId" TEXT,
    "note" TEXT,
    "doneAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Distribution_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "Distribution_status_idx" ON "Distribution"("status");
CREATE INDEX "Distribution_dueDate_idx" ON "Distribution"("dueDate");
