import { apiRoute } from "@/server/api";
import { deleteMessage } from "@/server/services/messages";

export const runtime = "nodejs";

/** Nachricht zurückziehen (Absender oder Admin) */
export const DELETE = apiRoute<{ id: string }>({ permission: "messages.send" }, async ({ params, session }) => deleteMessage(session.user, params.id));
