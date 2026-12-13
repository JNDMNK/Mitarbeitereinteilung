import { apiRoute, parseJson } from "@/server/api";
import { selfPlan, selfPlanSchema } from "@/server/services/self-planning";

export const runtime = "nodejs";

/** Mitarbeiter mit Freigabe: Baustelle auf dem eigenen Fahrzeug eintragen/ändern/entfernen */
export const POST = apiRoute({ permission: "planning.view" }, async ({ req, session }) => selfPlan(session.user, await parseJson(req, selfPlanSchema)));
