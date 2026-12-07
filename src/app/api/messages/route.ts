import { apiRoute, parseJson } from "@/server/api";
import { messageSendSchema, sendMessage } from "@/server/services/messages";

export const runtime = "nodejs";

/** Nachricht an Mitarbeiter schicken */
export const POST = apiRoute({ permission: "messages.send" }, async ({ req, session }) => {
  const input = await parseJson(req, messageSendSchema);
  return sendMessage(session.user, input);
});
