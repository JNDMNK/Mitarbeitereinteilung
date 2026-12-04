import { apiRoute } from "@/server/api";
import { checkForUpdate } from "@/server/system/update-check";

export const runtime = "nodejs";

/** Update-Prüfung sofort erneut ausführen (statt Zwischenspeicher) */
export const POST = apiRoute({ permission: "admin.settings" }, async () => {
  return checkForUpdate(process.env.APP_COMMIT || null, true);
});
