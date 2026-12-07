import { apiRoute } from "@/server/api";
import { deleteSiteFile } from "@/server/services/site-files";

export const runtime = "nodejs";

export const DELETE = apiRoute<{ id: string; fileId: string }>({ permission: "masterdata.edit" }, async ({ params, session }) =>
  deleteSiteFile(session.user.id, params.id, params.fileId),
);
