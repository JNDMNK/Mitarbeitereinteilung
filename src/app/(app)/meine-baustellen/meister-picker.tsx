"use client";

import { useRouter } from "next/navigation";

/** Auswahl des Meisters für Einteiler/Admin */
export function MeisterPicker({ options, value }: { options: { id: string; name: string; count: number }[]; value: string }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">Meister</span>
      <select
        value={value}
        onChange={(e) => router.push(`/meine-baustellen?meister=${encodeURIComponent(e.target.value)}`)}
        className="min-h-11 rounded-lg border border-line bg-white px-3 font-semibold"
      >
        {!options.some((o) => o.id === value) && <option value={value}>(eigene Ansicht)</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            👷 {o.name} ({o.count})
          </option>
        ))}
      </select>
    </label>
  );
}
