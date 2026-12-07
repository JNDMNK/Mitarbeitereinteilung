"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { InboxItem } from "@/server/services/messages";

export function when(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const today = new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  return day === today ? `heute ${time}` : `${d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" })} ${time}`;
}

/** Posteingang: beim Öffnen als gelesen markieren, "neu" bleibt bis zum nächsten Besuch sichtbar */
export function Inbox({ items, canRespond = true }: { items: InboxItem[]; canRespond?: boolean }) {
  // beim ersten Anzeigen ungelesene merken (Hervorhebung bleibt, auch wenn der Server sie schon als gelesen führt)
  const [fresh, setFresh] = useState<Set<string>>(() => new Set(items.filter((i) => !i.readAt).map((i) => i.id)));
  const unreadIds = items.filter((i) => !i.readAt).map((i) => i.id);
  const key = unreadIds.join(",");

  useEffect(() => {
    if (!key) return;
    const ids = key.split(",");
    const t = setTimeout(() => {
      setFresh((f) => new Set([...f, ...ids]));
      void api("/api/messages/read", { method: "POST", body: { ids } }).catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [key]);

  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-muted">
        Noch keine Nachrichten. Neue Nachrichten erscheinen hier{" "}
        <Link href="/konto#benachrichtigungen" className="font-semibold text-brand-700 underline">
          und auf Wunsch als Push aufs Handy
        </Link>
        .
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((m) => {
        const isNew = fresh.has(m.id);
        return (
          <li
            key={m.id}
            className={`rounded-lg border-l-4 px-3 py-2 ring-1 ${m.important ? "border-l-red-600 bg-red-50 ring-red-200" : isNew ? "border-l-brand-600 bg-brand-50 ring-brand-200" : "border-l-slate-300 bg-slate-50 ring-line"}`}
          >
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-bold">{m.sender}</span>
              {m.important && <span className="rounded bg-red-600 px-1.5 text-xs font-bold text-white">❗ Wichtig</span>}
              {isNew && <span className="rounded bg-brand-700 px-1.5 text-xs font-bold text-white">neu</span>}
              <span className="ml-auto text-xs text-muted">{when(m.createdAt)}</span>
            </div>
            <p className="mt-1 text-base break-words whitespace-pre-line">{m.body}</p>
            {canRespond && <Respond item={m} />}
          </li>
        );
      })}
    </ul>
  );
}

/** "👍 Verstanden" und kurze Antwort */
function Respond({ item }: { item: InboxItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(item.reply ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(body: { ack?: boolean; reply?: string | null }) {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/messages/respond", { method: "POST", body: { recipientId: item.id, ...body } });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {item.reply && !open && (
        <p className="rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-line">
          <span className="font-semibold">Deine Antwort:</span> {item.reply}
        </p>
      )}
      {!open ? (
        <div className="flex flex-wrap gap-2">
          {item.ackAt ? (
            <span className="flex min-h-10 items-center rounded-lg bg-green-100 px-3 text-sm font-semibold text-green-900">👍 Verstanden</span>
          ) : (
            <button type="button" disabled={busy} onClick={() => send({ ack: true })} className="min-h-10 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50">
              👍 Verstanden
            </button>
          )}
          <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50">
            💬 {item.reply ? "Antwort ändern" : "Antworten"}
          </button>
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ reply: text.trim() || null });
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            rows={2}
            autoFocus
            placeholder="z. B. Komme 10 Minuten später."
            className="block w-full rounded-lg border border-line bg-white px-3 py-2 text-base"
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
              Antwort senden
            </button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-lg px-3 text-sm font-semibold hover:bg-slate-100">
              Abbrechen
            </button>
          </div>
        </form>
      )}
      {err && <p className="text-sm font-semibold text-red-800">{err}</p>}
    </div>
  );
}
