import { apiRoute, parseJson } from "@/server/api";
import { createTemplate, listTemplates, templateSchema } from "@/server/services/message-templates";

export const runtime = "nodejs";

export const GET = apiRoute({ permission: "messages.send" }, async () => listTemplates());

/** neue Nachrichten-Vorlage (für alle Einteiler sichtbar) */
export const POST = apiRoute({ permission: "messages.send" }, async ({ req, session }) => createTemplate(session.user.id, await parseJson(req, templateSchema)));
