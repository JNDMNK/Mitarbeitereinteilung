import { apiRoute } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { vacuumIfDue } from "@/server/services/auto-cleanup";

export const runtime = "nodejs";

/** Datenbank verdichten (VACUUM) – sofort, unabhängig vom Zeitfenster */
export const POST = apiRoute({ permission: "admin.settings" }, async ({ session }) => {
  const done = await vacuumIfDue(new Date(), true);
  if (done) await audit(db, { userId: session.user.id, action: "system.vacuum", entityType: "System", summary: "Datenbank optimiert (VACUUM)" });
  return { ok: done };
});
