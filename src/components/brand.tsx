/* eslint-disable @next/next/no-img-element -- Logo kommt aus /api/logo, keine Bildoptimierung nötig */

/** Firmenlogo (falls vorhanden) + Firmenname. Logo auf festem weißem Grund (auch im Dunkelmodus), damit es auf Rot und Dunkel lesbar bleibt. */
export function Brand({ companyName, logoUrl, size = "sm" }: { companyName: string; logoUrl: string | null; size?: "sm" | "lg" }) {
  if (size === "lg") {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        {logoUrl && (
          <span className="rounded-lg bg-[#fff] p-2">
            <img src={logoUrl} alt={`Logo ${companyName}`} className="max-h-24 max-w-full object-contain" />
          </span>
        )}
        <span className="text-2xl font-bold">{companyName}</span>
      </div>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      {logoUrl && (
        <span className="flex h-10 shrink-0 items-center rounded-md bg-[#fff] px-1.5 py-1">
          <img src={logoUrl} alt="" className="h-full max-w-28 object-contain" />
        </span>
      )}
      {/* Handy: ggf. gekürzt; Computer: nie abschneiden (mit Logo erst ab breiten Bildschirmen, damit das Menü Platz hat) */}
      <span className={`truncate text-lg font-bold md:overflow-visible md:whitespace-nowrap ${logoUrl ? "hidden xl:inline" : ""}`}>{companyName}</span>
    </span>
  );
}
