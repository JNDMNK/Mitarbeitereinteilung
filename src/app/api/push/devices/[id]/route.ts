import { apiRoute } from "@/server/api";
import { db } from "@/server/db";

export const runtime = "nodejs";

/** eigenes Gerät entfernen */
export const DELETE = apiRoute<{ id: string }>({}, async ({ params, session }) => {
  await db.pushSubscription.deleteMany({ where: { id: params.id, userId: session.user.id } });
  return { ok: true };
});
