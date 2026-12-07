import { parsePushTypes } from "@/lib/push-types";
import { apiRoute } from "@/server/api";
import { db } from "@/server/db";
import { getVapid } from "@/server/push/push";

export const runtime = "nodejs";

/** öffentlicher Schlüssel und freigegebene Arten */
export const GET = apiRoute({}, async () => {
  const [{ publicKey }, s] = await Promise.all([getVapid(), db.appSettings.findUnique({ where: { id: 1 }, select: { pushEnabled: true, pushTypes: true } })]);
  return { publicKey, enabled: !!s?.pushEnabled, types: parsePushTypes(s?.pushTypes) };
});
