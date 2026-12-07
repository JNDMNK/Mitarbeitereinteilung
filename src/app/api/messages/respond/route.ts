import { apiRoute, parseJson } from "@/server/api";
import { messageRespondSchema, respondToMessage } from "@/server/services/messages";

export const runtime = "nodejs";

/** "Verstanden" / kurze Antwort des Empfängers */
export const POST = apiRoute({}, async ({ req, session }) => respondToMessage(session.user.id, await parseJson(req, messageRespondSchema)));
