import { distributionUpdateSchema, versionSchema } from "@/lib/masterdata-schemas";
import { apiRoute, parseJson } from "@/server/api";
import { deleteDistribution, updateDistribution } from "@/server/services/distributions";

/** Mitarbeiter mit Freigabe: nur Status; Einteiler mit Freigabe/Admin: alles */
export const PATCH = apiRoute<{ id: string }>({}, async ({ req, params, session }) => {
  const input = await parseJson(req, distributionUpdateSchema);
  return { distribution: await updateDistribution(session.user, params.id, input) };
});

export const DELETE = apiRoute<{ id: string }>({}, async ({ req, params, session }) => {
  const { version } = await parseJson(req, versionSchema);
  return deleteDistribution(session.user, params.id, version);
});
