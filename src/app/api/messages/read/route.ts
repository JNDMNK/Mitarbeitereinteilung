import { z } from "zod";
import { apiRoute, parseJson } from "@/server/api";
import { markRead } from "@/server/services/messages";

export const runtime = "nodejs";

const schema = z.object({ ids: z.array(z.string().min(1).max(64)).max(500).optional() });

/** eigene Nachrichten als gelesen markieren (ohne ids: alle) */
export const POST = apiRoute({}, async ({ req, session }) => {
  const { ids } = await parseJson(req, schema);
  return markRead(session.user.id, ids);
});
