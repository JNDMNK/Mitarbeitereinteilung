import { drawingUpdateSchema } from "@/lib/masterdata-schemas";
import { apiRoute, parseJson } from "@/server/api";
import { updateDrawing } from "@/server/services/drawings";

/** Zeichnerin: Status und Notiz; Auftraggeber/Admin: alles (inkl. Zurückziehen, nie Löschen) */
export const PATCH = apiRoute<{ id: string }>({}, async ({ req, params, session }) => {
  const input = await parseJson(req, drawingUpdateSchema);
  return { task: await updateDrawing(session.user, params.id, input) };
});
