/**
 * "Stand: hh:mm" der Darstellung. Liefert der Service Worker ohne Netz die
 * gespeicherte Kopie aus, blendet er per eingefügtem Stil den Hinweis
 * [data-offline-banner] ein (funktioniert auch ohne JavaScript und wenn nur
 * der Server nicht erreichbar ist).
 */
export function OfflineStamp({ renderedAt }: { renderedAt: Date }) {
  const time = renderedAt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const day = renderedAt.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
  return (
    <>
      <p className="text-xs text-muted">
        Stand: {day} {time} Uhr
      </p>
      <p data-offline-banner="" role="status" className="hidden rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950 ring-1 ring-amber-400">
        📴 Keine Verbindung – gespeicherte Einteilung vom {day} {time} Uhr. Spätere Änderungen sind hier nicht enthalten.
      </p>
    </>
  );
}
