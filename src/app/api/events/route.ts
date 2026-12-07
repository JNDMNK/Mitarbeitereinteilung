import { can } from "@/lib/roles";
import { getSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { randomUUID } from "node:crypto";
import { env } from "@/server/env";
import { changeBus, type ChangeEvent } from "@/server/events";
import { clientIp } from "@/server/request";
import { addLiveClient, removeLiveClient } from "@/server/system/live-clients";

// Server-Sent Events: meldet Änderungen sofort an alle offenen Clients.
// Hinter Nginx: proxy_buffering off + lange Timeouts (siehe README); zusätzlich X-Accel-Buffering: no.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Bitte anmelden.", { status: 401 });
  if (!can(session.user.role, "planning.view") && !can(session.user.role, "display.view")) return new Response("Keine Berechtigung.", { status: 403 });

  const encoder = new TextEncoder();
  const clientId = randomUUID();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const close = () => {
        if (closed) return;
        cleanup();
        try {
          controller.close();
        } catch {
          /* bereits geschlossen */
        }
      };

      const onChange = (e: ChangeEvent) => {
        // gezielte Meldungen (z. B. Nachrichten) nur an Empfänger, Absender und Einteiler
        if (e.userIds && e.userId !== session.user.id && !e.userIds.includes(session.user.id) && !can(session.user.role, "masterdata.edit")) return;
        const payload = { scope: e.scope, dates: e.dates ?? [], self: e.userId === session.user.id, at: e.at };
        send(`event: change\ndata: ${JSON.stringify(payload)}\n\n`);
      };
      changeBus.on("change", onChange);
      addLiveClient({
        id: clientId,
        userId: session.user.id,
        username: session.user.username,
        role: session.user.role,
        userAgent: req.headers.get("user-agent")?.slice(0, 200) ?? null,
        ip: clientIp(req.headers, env().trustProxyHops) || null,
        since: Date.now(),
      });

      // Herzschlag hält Proxys offen und prüft, ob die Sitzung noch gültig ist
      const heartbeat = setInterval(async () => {
        const valid = await db.session
          .findUnique({ where: { id: session.sessionId }, select: { expiresAt: true } })
          .then((s) => !!s && s.expiresAt > new Date())
          .catch(() => true);
        if (!valid) {
          send(`event: logout\ndata: {}\n\n`);
          close();
          return;
        }
        send(`: ping ${Date.now()}\n\n`);
      }, HEARTBEAT_MS);

      cleanup = () => {
        closed = true;
        clearInterval(heartbeat);
        changeBus.off("change", onChange);
        removeLiveClient(clientId);
      };

      req.signal.addEventListener("abort", close);
      // Reconnect-Wartezeit für den Browser + Begrüßung (Client weiß: verbunden)
      send(`retry: 5000\n\nevent: hello\ndata: {}\n\n`);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
