import "server-only";
import { z } from "zod";
import { db } from "../db";
import { badRequest, notFound } from "../errors";
import { publishChange } from "../events";
import { MESSAGE_MAX } from "./messages";

export const TEMPLATES_MAX = 30;

export const templateSchema = z.object({
  title: z.string().trim().min(1, "Bitte einen Namen angeben.").max(40),
  body: z.string().trim().min(1, "Bitte einen Text angeben.").max(MESSAGE_MAX),
});

export type MessageTemplateItem = { id: string; title: string; body: string };

export async function listTemplates(): Promise<MessageTemplateItem[]> {
  return db.messageTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, body: true } });
}

export async function createTemplate(actorId: string, input: z.infer<typeof templateSchema>) {
  const count = await db.messageTemplate.count();
  if (count >= TEMPLATES_MAX) throw badRequest(`Höchstens ${TEMPLATES_MAX} Vorlagen – bitte zuerst eine löschen.`);
  const max = await db.messageTemplate.aggregate({ _max: { sortOrder: true } });
  const t = await db.messageTemplate.create({
    data: { ...input, sortOrder: (max._max.sortOrder ?? 0) + 1, createdById: actorId },
    select: { id: true, title: true, body: true },
  });
  publishChange({ scope: "messages", userId: actorId });
  return t;
}

export async function deleteTemplate(actorId: string, id: string) {
  const res = await db.messageTemplate.deleteMany({ where: { id } });
  if (res.count === 0) throw notFound("Vorlage nicht gefunden.");
  publishChange({ scope: "messages", userId: actorId });
  return { ok: true };
}
