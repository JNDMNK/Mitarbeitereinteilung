import { apiRoute } from "@/server/api";
import { badRequest } from "@/server/errors";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { icalUrl, removeIcalToken, renewIcalToken } from "@/server/services/ical";

/** Eigenen Kalender-Abo-Link erzeugen bzw. erneuern (alter Link wird ungültig) */
export const POST = apiRoute({}, async ({ session }) => {
  if (!session.user.employeeId) throw badRequest("Ein Kalender-Abo gibt es nur für Logins, die mit einem Mitarbeiter verknüpft sind.");
  const token = await renewIcalToken(session.user.id);
  await audit(db, { userId: session.user.id, action: "user.ical", entityType: "User", entityId: session.user.id, summary: "Kalender-Abo-Link erzeugt/erneuert" });
  return { url: icalUrl(token) };
});

/** Kalender-Abo abschalten */
export const DELETE = apiRoute({}, async ({ session }) => {
  await removeIcalToken(session.user.id);
  return { ok: true };
});
