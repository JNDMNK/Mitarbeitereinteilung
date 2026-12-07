"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { apiUpload, api } from "@/lib/api-client";

export type SiteFileInfo = { id: string; name: string; mime: string; size: number };

export function fileIcon(mime: string) {
  return mime === "application/pdf" ? "📄" : "🖼️";
}

export function fileSize(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Pläne/Fotos einer Baustelle: hochladen, ansehen, löschen */
export function SiteFiles({ siteId, files: initial }: { siteId: string; files: SiteFileInfo[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setMsg(null);
    try {
      for (const file of Array.from(list)) {
        const form = new FormData();
        form.append("file", file);
        const saved = await apiUpload<SiteFileInfo>(`/api/sites/${siteId}/files`, form);
        setFiles((f) => [...f, saved]);
      }
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(f: SiteFileInfo) {
    if (!confirm(`„${f.name}“ löschen?`)) return;
    try {
      await api(`/api/sites/${siteId}/files/${f.id}`, { method: "DELETE" });
      setFiles((l) => l.filter((x) => x.id !== f.id));
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  return (
    <div>
      <p className="mb-1 font-semibold">📎 Pläne & Fotos</p>
      {files.length > 0 && (
        <ul className="mb-2 divide-y divide-line rounded-lg ring-1 ring-line">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-1 text-sm">
              <a href={`/api/site-files/${f.id}`} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-semibold text-brand-700 underline">
                {fileIcon(f.mime)} {f.name}
              </a>
              <span className="shrink-0 text-xs text-muted">{fileSize(f.size)}</span>
              <button type="button" onClick={() => remove(f)} className="min-h-9 shrink-0 rounded-lg px-2 font-semibold text-red-800 hover:bg-red-50" aria-label={`${f.name} löschen`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-4 font-semibold hover:bg-slate-50 ${busy ? "opacity-60" : ""}`}>
        {busy ? "Lädt hoch …" : "＋ Datei hinzufügen"}
        <input
          ref={input}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
          className="sr-only"
          disabled={busy}
          onChange={(e) => upload(e.target.files)}
        />
      </label>
      <span className="ml-2 text-xs text-muted">PDF oder Foto, je max. 9 MB</span>
      {msg && <p className="mt-1 text-sm font-semibold text-red-800">{msg}</p>}
    </div>
  );
}
