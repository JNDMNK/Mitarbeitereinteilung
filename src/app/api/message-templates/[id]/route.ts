import { apiRoute } from "@/server/api";
import { deleteTemplate } from "@/server/services/message-templates";

export const runtime = "nodejs";

export const DELETE = apiRoute<{ id: string }>({ permission: "messages.send" }, async ({ params, session }) => deleteTemplate(session.user.id, params.id));
