import "server-only";
import type { z } from "zod";
import { DRAWING_PRIORITY_LABELS, DRAWING_STATUS_LABELS, asDrawingPriority, asDrawingStatus, canOrderDrawings, canSeeDrawings } from "@/lib/drawings";
import { formatDate } from "@/lib/dates";
import type { drawingCreateSchema, drawingUpdateSchema } from "@/lib/masterdata-schemas";
import type { SessionUser } from "../auth/session";
import { audit } from "../audit";
import { db } from "../db";
import { conflict, forbidden, notFound } from "../errors";
import { publishChange } from "../events";

export const drawingSelect = {
  id: true,
  projectNumber: true,
  title: true,
  dueDate: true,
  priority: true,
  status: true,
  filePath: true,
  note: true,
  active: true,
  doneAt: true,
  version: true,
  updatedAt: true,
  createdAt: true,
  createdBy: { select: { id: true, username: true, employee: { select: { firstName: true, lastName: true } } } },
} as const;

/** Alle offenen, zurückgezogene nur für Auftraggeber; erledigte der letzten `doneDays` Tage */
export async function listDrawings(user: SessionUser, doneDays = 60) {
  const since = new Date(Date.now() - doneDays * 86_400_000);
  return db.drawingTask.findMany({
    where: {
      ...(canOrderDrawings(user) ? {} : { active: true }),
      OR: [{ status: { not: "DONE" } }, { doneAt: { gte: since } }, { doneAt: null }],
    },
    select: drawingSelect,
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });
}

export function assertCanSeeDrawings(user: SessionUser) {
  if (!canSeeDrawings(user)) throw forbidden("Die Zeichner-Aufträge sind für Ihr Konto nicht freigegeben.");
}
function assertCanOrder(user: SessionUser) {
  if (!canOrderDrawings(user)) throw forbidden("Aufträge anlegen und bearbeiten dürfen nur dafür freigegebene Benutzer.");
}

const fmt = (v: string | null | undefined) => (v ? formatDate(v) : "–");

export async function createDrawing(user: SessionUser, input: z.infer<typeof drawingCreateSchema>) {
  assertCanOrder(user);
  const d = await db.$transaction(async (tx) => {
    const created = await tx.drawingTask.create({
      data: { ...input, createdById: user.id, doneAt: input.status === "DONE" ? new Date() : null },
      select: drawingSelect,
    });
    await audit(tx, {
      userId: user.id,
      action: "drawing.create",
      entityType: "DrawingTask",
      entityId: created.id,
      summary: `Zeichner-Auftrag ${created.projectNumber} angelegt: ${created.title} (bis ${fmt(created.dueDate)}, ${DRAWING_PRIORITY_LABELS[asDrawingPriority(created.priority)]})`,
    });
    return created;
  });
  publishChange({ scope: "drawings", userId: user.id });
  return d;
}

export async function updateDrawing(user: SessionUser, id: string, input: z.infer<typeof drawingUpdateSchema>) {
  assertCanSeeDrawings(user);
  const { version, ...fields } = input;
  const keys = Object.keys(fields).filter((k) => fields[k as keyof typeof fields] !== undefined);
  // die Zeichnerin darf nur Status und Notiz ändern
  if (keys.some((k) => k !== "status" && k !== "note")) assertCanOrder(user);

  const d = await db.$transaction(async (tx) => {
    const current = await tx.drawingTask.findUnique({ where: { id } });
    if (!current) throw notFound("Den Auftrag gibt es nicht mehr.");
    if (!current.active && !canOrderDrawings(user)) throw notFound("Den Auftrag gibt es nicht mehr.");
    if (current.version !== version) throw conflict();

    const statusChanged = fields.status !== undefined && fields.status !== current.status;
    // Datensatz wird nie gelöscht, nur auf „zurückgezogen“ gesetzt (active = false)
    const updated = await tx.drawingTask.update({
      where: { id },
      data: {
        ...fields,
        ...(statusChanged ? { doneAt: fields.status === "DONE" ? new Date() : null } : {}),
        version: { increment: 1 },
      },
      select: drawingSelect,
    });
    const changes: string[] = [];
    if (statusChanged) changes.push(`Status → ${DRAWING_STATUS_LABELS[asDrawingStatus(fields.status!)]}`);
    if (fields.projectNumber !== undefined && fields.projectNumber !== current.projectNumber) changes.push(`Projekt-Nr. → ${fields.projectNumber}`);
    if (fields.title !== undefined && fields.title !== current.title) changes.push("Aufgabe geändert");
    if (fields.dueDate !== undefined && fields.dueDate !== current.dueDate) changes.push(`bis → ${fmt(fields.dueDate)}`);
    if (fields.priority !== undefined && fields.priority !== current.priority) changes.push(`Wichtigkeit → ${DRAWING_PRIORITY_LABELS[asDrawingPriority(fields.priority)]}`);
    if (fields.filePath !== undefined && fields.filePath !== current.filePath) changes.push("Dateipfad geändert");
    if (fields.note !== undefined && fields.note !== current.note) changes.push("Notiz geändert");
    if (fields.active !== undefined && fields.active !== current.active) changes.push(fields.active ? "wieder aktiviert" : "zurückgezogen");
    await audit(tx, {
      userId: user.id,
      action: statusChanged && keys.length === 1 ? "drawing.status" : "drawing.update",
      entityType: "DrawingTask",
      entityId: id,
      summary: `Zeichner-Auftrag ${current.projectNumber} geändert${changes.length ? ": " + changes.join(", ") : ""}`,
    });
    return updated;
  });
  publishChange({ scope: "drawings", userId: user.id });
  return d;
}
