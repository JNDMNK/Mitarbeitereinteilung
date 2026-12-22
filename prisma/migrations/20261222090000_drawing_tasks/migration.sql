-- Zeichner-Aufträge: Aufgaben der Meister für die Zeichnerin; Freigabe pro Benutzer
ALTER TABLE "User" ADD COLUMN "drawingAccess" TEXT NOT NULL DEFAULT 'NONE';

CREATE TABLE "DrawingTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "filePath" TEXT,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "doneAt" DATETIME,
    "createdById" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DrawingTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "DrawingTask_status_idx" ON "DrawingTask"("status");
CREATE INDEX "DrawingTask_dueDate_idx" ON "DrawingTask"("dueDate");
