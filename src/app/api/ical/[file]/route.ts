import { buildIcalForToken } from "@/server/services/ical";

// Kalender-Abo: ohne Anmeldung, geschützt über den geheimen Schlüssel im Link
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const token = file.replace(/\.ics$/i, "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Nicht gefunden.", { status: 404 });
  const cal = await buildIcalForToken(token);
  if (!cal) return new Response("Nicht gefunden.", { status: 404 });
  return new Response(cal.ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="einteilung.ics"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
