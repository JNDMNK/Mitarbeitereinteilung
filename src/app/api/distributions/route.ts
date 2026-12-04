import { distributionCreateSchema } from "@/lib/masterdata-schemas";
import { apiRoute, parseJson } from "@/server/api";
import { assertCanSee, createDistribution, listDistributions } from "@/server/services/distributions";

// Rechte werden pro Benutzer (Freigabe „Verteilerbau“) im Service geprüft
export const GET = apiRoute({}, async ({ session }) => {
  assertCanSee(session.user);
  return { distributions: await listDistributions() };
});

export const POST = apiRoute({}, async ({ req, session }) => {
  const input = await parseJson(req, distributionCreateSchema);
  return { distribution: await createDistribution(session.user, input) };
});
