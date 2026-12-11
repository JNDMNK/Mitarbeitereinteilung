import { apiRoute, parseJson } from "@/server/api";
import { importSites, siteImportSchema } from "@/server/services/site-import";

export const runtime = "nodejs";

/** ausgewählte Projekte aus dem ERP als Baustellen anlegen */
export const POST = apiRoute({ permission: "masterdata.edit" }, async ({ req, session }) => importSites(session.user.id, await parseJson(req, siteImportSchema)));
