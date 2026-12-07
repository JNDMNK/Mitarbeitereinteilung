"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
export function Inbox({ items }: { items: InboxItem[] }) {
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
          </li>
        );
      })}
    </ul>
  );
}
