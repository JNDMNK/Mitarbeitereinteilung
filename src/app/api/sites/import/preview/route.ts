import { apiRoute } from "@/server/api";
import { badRequest } from "@/server/errors";
import { IMPORT_MAX_BYTES, previewImport, readErpFile } from "@/server/services/site-import";

export const runtime = "nodejs";

/** ERP-Liste lesen und mit vorhandenen Baustellen abgleichen (legt noch nichts an) */
export const POST = apiRoute({ permission: "masterdata.edit" }, async ({ req }) => {
  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > IMPORT_MAX_BYTES + 256 * 1024) throw badRequest("Die Datei darf höchstens 9 MB groß sein.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Ungültiger Upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Bitte eine Datei auswählen.");
  const rows = await readErpFile(file.name, new Uint8Array(await file.arrayBuffer()));
  return { rows: await previewImport(rows) };
});
