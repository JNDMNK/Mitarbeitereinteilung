import { apiRoute } from "@/server/api";
import { notFound } from "@/server/errors";
import { readSiteFile } from "@/server/services/site-files";

export const runtime = "nodejs";

/** Datei einer Baustelle anzeigen/herunterladen (alle angemeldeten Benutzer) */
export const GET = apiRoute<{ fileId: string }>({ permission: "planning.view" }, async ({ req, params }) => {
  const f = await readSiteFile(params.fileId);
  if (!f) throw notFound("Datei nicht gefunden (evtl. gelöscht oder nach einer Wiederherstellung nicht mehr vorhanden).");
  const download = new URL(req.url).searchParams.has("download");
  const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.data.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
      // Bilder ohne Skripte anzeigen; PDF braucht den Viewer des Browsers
      ...(f.mime.startsWith("image/") ? { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } : {}),
    },
  });
});
