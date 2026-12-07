"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import type { SentItem } from "@/server/services/messages";
import { when } from "./inbox";

/** gesendete Nachrichten mit Lesebestätigung */
export function SentList({ items, isAdmin }: { items: SentItem[]; isAdmin: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function remove(id: string) {
    if (!confirm("Nachricht zurückziehen? Sie verschwindet auch bei den Empfängern.")) return;
    setBusy(id);
    try {
      await api(`/api/messages/${id}`, { method: "DELETE" });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0) return <p className="py-4 text-center text-muted">Noch nichts gesendet.</p>;
  return (
    <ul className="space-y-2">
      {items.map((m) => {
        const read = m.recipients.filter((r) => r.readAt).length;
        const acks = m.recipients.filter((r) => r.ackAt).length;
        const replies = m.recipients.filter((r) => r.reply);
        const all = read === m.recipients.length;
        return (
          <li key={m.id} className={`rounded-lg border-l-4 bg-slate-50 px-3 py-2 ring-1 ring-line ${m.important ? "border-l-red-600" : "border-l-slate-300"}`}>
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-bold">{m.mine ? "Du" : m.sender}</span>
              {m.important && <span className="rounded bg-red-600 px-1.5 text-xs font-bold text-white">❗ Wichtig</span>}
              <span className="ml-auto text-xs text-muted">{when(m.createdAt)}</span>
            </div>
            <p className="mt-1 break-words whitespace-pre-line">{m.body}</p>
            {replies.length > 0 && (
              <ul className="mt-1 space-y-1">
                {replies.map((r, i) => (
                  <li key={i} className="rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-line">
                    <span className="font-semibold">💬 {r.name}:</span> {r.reply}
                    {r.repliedAt && <span className="ml-1 text-xs text-muted">({when(r.repliedAt)})</span>}
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer font-semibold">
                <span className={all ? "text-green-800" : "text-muted"}>
                  {all ? "✓✓" : "✓"} gelesen {read}/{m.recipients.length}
                </span>
                {acks > 0 && <span className="ml-2 text-green-800">👍 {acks}</span>}
                {replies.length > 0 && <span className="ml-2 text-brand-800">💬 {replies.length}</span>}
              </summary>
              <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-x-4 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
                {m.recipients.map((r, i) => (
                  <li key={i} className="flex items-center gap-1.5 truncate">
                    <span className={r.readAt ? "text-green-700" : "text-slate-400"} aria-hidden>
                      {r.readAt ? "✓" : "○"}
                    </span>
                    <span className="truncate">{r.name}</span>
                    {r.ackAt && <span title="Verstanden">👍</span>}
                    {r.readAt && <span className="text-xs text-muted">{when(r.readAt)}</span>}
                  </li>
                ))}
              </ul>
            </details>
            {(m.mine || isAdmin) && (
              <button type="button" onClick={() => remove(m.id)} disabled={busy === m.id} className="mt-1 min-h-9 rounded-lg px-2 text-sm font-semibold text-red-800 hover:bg-red-50">
                Zurückziehen
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
