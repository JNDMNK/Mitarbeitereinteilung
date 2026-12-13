import { apiRoute, parseJson } from "@/server/api";
import { ackTeamChanges, listTeamChanges, teamChangesAckSchema } from "@/server/services/team-changes";

export const runtime = "nodejs";

/** „Vom Team geändert“: Änderungen der Mitarbeiter an ihrer eigenen Einteilung */
export const GET = apiRoute({ permission: "planning.edit" }, async ({ session }) => listTeamChanges(session.user.id));

/** gesehen / bestätigt */
export const POST = apiRoute({ permission: "planning.edit" }, async ({ req, session }) => ackTeamChanges(session.user.id, await parseJson(req, teamChangesAckSchema)));
