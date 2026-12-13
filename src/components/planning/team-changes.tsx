"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { api } from "@/lib/api-client";
import { formatDateTimeShort } from "@/lib/dates";

type TeamChange = { id: string; createdAt: string; date: string | null; summary: string; action: string; by: string };

const ICON: Record<string, string> = { "assignment.create": "➕", "assignment.update": "✏️", "assignment.delete": "✕" };

/** Knopf „✏️ Vom Team geändert“ mit Liste der Änderungen, die Mitarbeiter selbst gemacht haben */
export function TeamChangesButton({ onOpenDay }: { onOpenDay: (date: string) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Schlüssel unter "planning" → wird bei jeder Live-Änderung mit neu geladen
  const q = useQuery({
    queryKey: ["planning", "team-changes"],
    queryFn: ({ signal }) => api<{ entries: TeamChange[]; open: number }>("/api/planning/team-changes", { signal }),
    refetchInterval: 120_000,
    staleTime: 5_000,
  });
  const entries = q.data?.entries ?? [];
  const count = entries.length;
  if (count === 0 && !q.data?.open) return null;

  async function ackAll() {
    setBusy(true);
    try {
      await api("/api/planning/team-changes", { body: {} });
      await qc.invalidateQueries({ queryKey: ["planning"] });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-11 items-center gap-1 rounded-lg bg-amber-200 px-3 font-semibold text-amber-950 ring-1 ring-amber-500 hover:bg-amber-300"
        title="Änderungen, die Mitarbeiter selbst an ihrer Einteilung gemacht haben"
      >
        ✏️ Vom Team geändert
        <span className="rounded-full bg-amber-950 px-2 text-sm text-white">{count || q.data?.open}</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="✏️ Vom Team geändert">
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Änderungen, die Mitarbeiter mit dem Recht „Eigene Einteilung anpassen“ selbst gemacht haben. Selbst eingetragene Einsätze sind in der Planung gelb mit ✏️ markiert, bis du sie bestätigst oder
            änderst.
          </p>
          {count === 0 ? (
            <p className="rounded-lg bg-slate-50 p-3 text-sm">Keine neuen Änderungen. {q.data?.open ? `${q.data.open} markierte Einsätze sind noch nicht bestätigt.` : ""}</p>
          ) : (
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
              {entries.map((e) => (
                <li key={e.id} className="rounded-lg border border-line p-2 text-sm">
                  <p className="text-xs text-muted">
                    {ICON[e.action] ?? "•"} <strong className="text-ink">{e.by}</strong> · {formatDateTimeShort(e.createdAt)}
                  </p>
                  <p>{e.summary}</p>
                  {e.date && (
                    <button
                      type="button"
                      className="mt-1 min-h-9 text-sm font-semibold text-brand-700 underline"
                      onClick={() => {
                        setOpen(false);
                        onOpenDay(e.date!);
                      }}
                    >
                      Tag in der Planung zeigen →
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Schließen
            </Button>
            <Button disabled={busy} onClick={() => void ackAll()}>
              ✓ Alles gesehen
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
