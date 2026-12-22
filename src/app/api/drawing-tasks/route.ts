import { drawingCreateSchema } from "@/lib/masterdata-schemas";
import { apiRoute, parseJson } from "@/server/api";
import { assertCanSeeDrawings, createDrawing, listDrawings } from "@/server/services/drawings";

// Rechte werden pro Benutzer (Freigabe „Zeichner-Aufträge“) im Service geprüft
export const GET = apiRoute({}, async ({ session }) => {
  assertCanSeeDrawings(session.user);
  return { tasks: await listDrawings(session.user) };
});

export const POST = apiRoute({}, async ({ req, session }) => {
  const input = await parseJson(req, drawingCreateSchema);
  return { task: await createDrawing(session.user, input) };
});
