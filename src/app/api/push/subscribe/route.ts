import { z } from "zod";
import { apiRoute, parseJson } from "@/server/api";
import { db } from "@/server/db";
import { badRequest } from "@/server/errors";
import { scheduleAssignmentCheck } from "@/server/push/assignment-watch";
import { deviceLabel, isAllowedEndpoint } from "@/server/push/push";

export const runtime = "nodejs";

const MAX_DEVICES = 10;

const subSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** Gerät für Push anmelden */
export const POST = apiRoute({}, async ({ req, session }) => {
  const sub = await parseJson(req, subSchema);
  if (!isAllowedEndpoint(sub.endpoint)) {
    const host = new URL(sub.endpoint).hostname;
    console.warn(`[push] Push-Dienst nicht zugelassen: ${host}`);
    throw badRequest(`Der Push-Dienst dieses Browsers (${host}) wird nicht unterstützt. Bitte Chrome oder Firefox verwenden und dem Admin diese Meldung schicken.`);
  }
  const device = deviceLabel(req.headers.get("user-agent"));
  // gleiches Gerät, evtl. vorher anderer Benutzer -> übernehmen
  await db.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    update: { userId: session.user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device, failures: 0 },
    create: { userId: session.user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device },
  });
  // höchstens 10 Geräte je Benutzer (älteste fallen raus)
  const old = await db.pushSubscription.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (old.length) await db.pushSubscription.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  // aktuellen Stand der Einteilung als Ausgangspunkt merken
  scheduleAssignmentCheck(undefined, 5_000);
  return { ok: true };
});

/** Gerät abmelden */
export const DELETE = apiRoute({}, async ({ req, session }) => {
  const { endpoint } = await parseJson(req, z.object({ endpoint: z.string().max(1000) }));
  await db.pushSubscription.deleteMany({ where: { endpoint, userId: session.user.id } });
  return { ok: true };
});
