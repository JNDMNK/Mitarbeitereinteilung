import { apiRoute, parseJson } from "@/server/api";
import { siteSyncSchema, syncSites } from "@/server/services/site-import";

export const runtime = "nodejs";

/** Abweichungen aus dem ERP (Adresse, Kunde, Name, abgeschlossen) in vorhandene Baustellen übernehmen */
export const POST = apiRoute({ permission: "masterdata.edit" }, async ({ req, session }) => syncSites(session.user.id, await parseJson(req, siteSyncSchema)));
