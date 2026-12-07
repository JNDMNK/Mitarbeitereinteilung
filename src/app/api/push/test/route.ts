import { apiRoute } from "@/server/api";
import { badRequest } from "@/server/errors";
import { sendPush } from "@/server/push/push";

export const runtime = "nodejs";

/** Testmeldung an die eigenen Geräte */
export const POST = apiRoute({}, async ({ session }) => {
  const n = await sendPush([session.user.id], "test", { title: "🔔 Test-Benachrichtigung", body: "Push funktioniert auf diesem Gerät.", url: "/konto", tag: "test" }, { force: true });
  if (n === 0) throw badRequest("Kein Gerät erreicht. Bitte Benachrichtigungen auf diesem Gerät neu aktivieren.");
  return { delivered: n };
});
