import { z } from "zod";
import { PUSH_TYPES } from "@/lib/push-types";
import { apiRoute, parseJson } from "@/server/api";
import { db } from "@/server/db";

export const runtime = "nodejs";

/** persönlich abgeschaltete Arten */
export const PATCH = apiRoute({}, async ({ req, session }) => {
  const { muted } = await parseJson(req, z.object({ muted: z.array(z.enum(PUSH_TYPES)).max(PUSH_TYPES.length) }));
  await db.user.update({ where: { id: session.user.id }, data: { pushMuted: [...new Set(muted)].join(",") } });
  return { muted };
});
