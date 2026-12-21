import { absenceRemoveDaysSchema } from "@/lib/masterdata-schemas";
import { apiRoute, parseJson } from "@/server/api";
import { removeAbsenceDays } from "@/server/services/absences";

export const POST = apiRoute<{ id: string }>({ permission: "absences.edit" }, async ({ req, params, session }) => {
  const input = await parseJson(req, absenceRemoveDaysSchema);
  return removeAbsenceDays(session.user.id, params.id, input);
});
