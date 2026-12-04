import { apiRoute } from "@/server/api";
import { audit } from "@/server/audit";
import { destroyUserSessions } from "@/server/auth/session";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";

/** Alle Sitzungen eines Benutzers beenden (die eigene aktuelle bleibt bestehen) */
export const DELETE = apiRoute<{ userId: string }>({ permission: "admin.users" }, async ({ params, session }) => {
  const user = await db.user.findUnique({ where: { id: params.userId }, select: { id: true, username: true } });
  if (!user) throw notFound("Benutzer nicht gefunden.");
  const before = await db.session.count({ where: { userId: user.id } });
  await destroyUserSessions(user.id, user.id === session.user.id ? session.sessionId : undefined);
  const after = await db.session.count({ where: { userId: user.id } });
  await audit(db, { userId: session.user.id, action: "user.logout_all", entityType: "User", entityId: user.id, summary: `Alle Sitzungen von "${user.username}" beendet (${before - after})` });
  return { ok: true, ended: before - after };
});
