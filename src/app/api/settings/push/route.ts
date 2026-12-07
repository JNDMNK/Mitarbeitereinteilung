import { z } from "zod";
import { PUSH_TYPE_INFO, PUSH_TYPES } from "@/lib/push-types";
import { apiRoute, parseJson } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { badRequest } from "@/server/errors";
import { resetVapidCache } from "@/server/push/push";

export const runtime = "nodejs";

const schema = z.object({
  pushEnabled: z.boolean(),
  pushTypes: z.array(z.enum(PUSH_TYPES)).max(PUSH_TYPES.length),
  pushDailyHour: z.number().int().min(12).max(23),
  vapidSubject: z.string().trim().max(200).nullable(),
});

/** Push-Einstellungen (Admin) */
export const PUT = apiRoute({ permission: "admin.settings" }, async ({ req, session }) => {
  const input = await parseJson(req, schema);
  const subject = input.vapidSubject || null;
  if (subject && !/^(https:\/\/[^\s]+|mailto:[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(subject)) throw badRequest("Kontakt bitte als https://… oder mailto:name@firma.de angeben.");
  const types = PUSH_TYPES.filter((t) => input.pushTypes.includes(t));
  await db.appSettings.update({ where: { id: 1 }, data: { pushEnabled: input.pushEnabled, pushTypes: types.join(","), pushDailyHour: input.pushDailyHour, vapidSubject: subject } });
  resetVapidCache();
  await audit(db, {
    userId: session.user.id,
    action: "settings.push",
    entityType: "AppSettings",
    entityId: "1",
    summary: `Push-Benachrichtigungen ${input.pushEnabled ? "an" : "aus"}${input.pushEnabled ? `: ${types.map((t) => PUSH_TYPE_INFO[t].label).join(", ") || "keine Arten"}` : ""}`,
  });
  return { ok: true };
});
