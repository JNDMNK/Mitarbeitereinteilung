import { isIsoDate, todayIso } from "@/lib/dates";
import { apiRoute } from "@/server/api";
import { recipientOptions } from "@/server/services/messages";

export const runtime = "nodejs";

/** Empfängerliste mit "eingeteilt am Tag" */
export const GET = apiRoute({ permission: "messages.send" }, async ({ req }) => {
  const d = new URL(req.url).searchParams.get("datum");
  return { recipients: await recipientOptions(isIsoDate(d) ? d : todayIso()) };
});
