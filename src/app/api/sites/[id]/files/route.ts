import { apiRoute } from "@/server/api";
import { badRequest } from "@/server/errors";
import { saveSiteFile, SITE_FILE_MAX_BYTES } from "@/server/services/site-files";

export const runtime = "nodejs";

/** Plan/Foto zur Baustelle hochladen */
export const POST = apiRoute<{ id: string }>({ permission: "masterdata.edit" }, async ({ req, params, session }) => {
  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > SITE_FILE_MAX_BYTES + 256 * 1024) throw badRequest("Die Datei darf höchstens 9 MB groß sein.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Ungültiger Upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Bitte eine Datei auswählen.");
  return saveSiteFile(session.user.id, params.id, file.name, new Uint8Array(await file.arrayBuffer()));
});
