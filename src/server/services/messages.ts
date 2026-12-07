import "server-only";
import { z } from "zod";
import { formatDate, todayIso } from "@/lib/dates";
import { audit } from "../audit";
import { db } from "../db";
import { badRequest, forbidden, notFound } from "../errors";
import { publishChange } from "../events";
import { sendPush } from "../push/push";

export const MESSAGE_MAX = 1000;

export const messageSendSchema = z.object({
  body: z.string().trim().min(1, "Bitte eine Nachricht eingeben.").max(MESSAGE_MAX, `Höchstens ${MESSAGE_MAX} Zeichen.`),
  important: z.boolean().optional(),
  userIds: z.array(z.string().min(1).max(64)).min(1, "Bitte mindestens einen Empfänger wählen.").max(500),
});

export type InboxItem = { id: string; messageId: string; body: string; important: boolean; createdAt: string; sender: string; readAt: string | null };
export type SentItem = {
  id: string;
  body: string;
  important: boolean;
  createdAt: string;
  sender: string;
  mine: boolean;
  recipients: { name: string; readAt: string | null }[];
};
export type RecipientOption = {
  userId: string;
  name: string;
  role: string;
  department: { id: string; name: string; color: string } | null;
  /** am gewählten Tag eingeteilt (Fahrzeug/Raum) */
  planned: boolean;
  absent: boolean;
  hasPush: boolean;
};

function userName(u: { username: string; employee: { firstName: string; lastName: string } | null } | null): string {
  if (!u) return "gelöschter Benutzer";
  return u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : u.username;
}

const userNameSelect = { username: true, employee: { select: { firstName: true, lastName: true } } } as const;

export async function unreadCount(userId: string): Promise<number> {
  return db.messageRecipient.count({ where: { userId, readAt: null } });
}

export async function listInbox(userId: string, take = 100): Promise<InboxItem[]> {
  const rows = await db.messageRecipient.findMany({
    where: { userId },
    orderBy: { message: { createdAt: "desc" } },
    take,
    select: { id: true, readAt: true, message: { select: { id: true, body: true, important: true, createdAt: true, sender: { select: userNameSelect } } } },
  });
  return rows.map((r) => ({
    id: r.id,
    messageId: r.message.id,
    body: r.message.body,
    important: r.message.important,
    createdAt: r.message.createdAt.toISOString(),
    sender: userName(r.message.sender),
    readAt: r.readAt?.toISOString() ?? null,
  }));
}

/** gesendete Nachrichten (alle Einteiler sehen alle – gemeinsames Postausgangsbuch) */
export async function listSent(viewerId: string, take = 50): Promise<SentItem[]> {
  const rows = await db.message.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      body: true,
      important: true,
      createdAt: true,
      senderId: true,
      sender: { select: userNameSelect },
      recipients: { select: { readAt: true, user: { select: userNameSelect } } },
    },
  });
  return rows.map((m) => ({
    id: m.id,
    body: m.body,
    important: m.important,
    createdAt: m.createdAt.toISOString(),
    sender: userName(m.sender),
    mine: m.senderId === viewerId,
    recipients: m.recipients
      .map((r) => ({ name: userName(r.user), readAt: r.readAt?.toISOString() ?? null }))
      .sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt) || a.name.localeCompare(b.name, "de")),
  }));
}

/** Empfänger zur Auswahl: alle aktiven Logins außer Monitor, mit Abteilung und Einteilung am Tag */
export async function recipientOptions(date: string): Promise<RecipientOption[]> {
  const users = await db.user.findMany({
    where: { active: true, role: { not: "DISPLAY" } },
    select: {
      id: true,
      username: true,
      role: true,
      _count: { select: { pushSubscriptions: true } },
      employee: { select: { id: true, firstName: true, lastName: true, active: true, department: { select: { id: true, name: true, color: true } } } },
    },
  });
  const empIds = users.flatMap((u) => (u.employee ? [u.employee.id] : []));
  const [crew, absent] = await Promise.all([
    db.crewMember.findMany({ where: { date, employeeId: { in: empIds } }, select: { employeeId: true } }),
    db.absence.findMany({ where: { employeeId: { in: empIds }, startDate: { lte: date }, endDate: { gte: date } }, select: { employeeId: true } }),
  ]);
  const planned = new Set(crew.map((c) => c.employeeId));
  const away = new Set(absent.map((a) => a.employeeId));
  return users
    .map((u) => ({
      userId: u.id,
      name: u.employee ? `${u.employee.lastName}, ${u.employee.firstName}` : u.username,
      role: u.role,
      department: u.employee?.department ?? null,
      planned: !!u.employee && planned.has(u.employee.id),
      absent: !!u.employee && away.has(u.employee.id),
      hasPush: u._count.pushSubscriptions > 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export async function sendMessage(actor: { id: string }, input: z.infer<typeof messageSendSchema>) {
  const ids = [...new Set(input.userIds)];
  const valid = await db.user.findMany({ where: { id: { in: ids }, active: true, role: { not: "DISPLAY" } }, select: { id: true } });
  if (valid.length === 0) throw badRequest("Keiner der gewählten Empfänger ist (noch) aktiv.");
  const sender = await db.user.findUnique({ where: { id: actor.id }, select: userNameSelect });
  const msg = await db.$transaction(async (tx) => {
    const m = await tx.message.create({
      data: { senderId: actor.id, body: input.body, important: !!input.important, recipients: { create: valid.map((u) => ({ userId: u.id })) } },
      select: { id: true },
    });
    await audit(tx, {
      userId: actor.id,
      action: "message.send",
      entityType: "Message",
      entityId: m.id,
      summary: `Nachricht an ${valid.length} Empfänger: „${input.body.slice(0, 80)}${input.body.length > 80 ? "…" : ""}“`,
    });
    return m;
  });
  const recipientIds = valid.map((u) => u.id);
  publishChange({ scope: "messages", userId: actor.id, userIds: recipientIds });
  const pushed = await sendPush(
    recipientIds.filter((id) => id !== actor.id),
    "message",
    { title: `${input.important ? "❗ Wichtig" : "💬 Nachricht"} von ${userName(sender)}`, body: input.body, url: "/nachrichten", tag: `msg-${msg.id}` },
    { urgent: !!input.important },
  );
  return { id: msg.id, recipients: valid.length, pushed };
}

/** als gelesen markieren (eigene) */
export async function markRead(userId: string, ids?: string[]) {
  const res = await db.messageRecipient.updateMany({
    where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  if (res.count) publishChange({ scope: "messages", userId, userIds: [userId] });
  return { updated: res.count };
}

/** zurückziehen: Absender oder Admin */
export async function deleteMessage(actor: { id: string; role: string }, id: string) {
  const m = await db.message.findUnique({ where: { id }, select: { senderId: true, body: true, createdAt: true, recipients: { select: { userId: true } } } });
  if (!m) throw notFound("Nachricht nicht gefunden.");
  if (m.senderId !== actor.id && actor.role !== "ADMIN") throw forbidden("Nur der Absender oder ein Admin kann die Nachricht löschen.");
  await db.$transaction(async (tx) => {
    await tx.message.delete({ where: { id } });
    await audit(tx, {
      userId: actor.id,
      action: "message.delete",
      entityType: "Message",
      entityId: id,
      summary: `Nachricht vom ${formatDate(todayIso(m.createdAt))} gelöscht: „${m.body.slice(0, 80)}“`,
    });
  });
  publishChange({ scope: "messages", userId: actor.id, userIds: m.recipients.map((r) => r.userId) });
  return { ok: true };
}
