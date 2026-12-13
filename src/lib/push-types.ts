// Arten von Push-Benachrichtigungen – gemeinsam für Server und Oberfläche

export const PUSH_TYPES = ["message", "assignment", "absence", "daily", "distribution", "vehicle", "system"] as const;
export type PushType = (typeof PUSH_TYPES)[number];

export const PUSH_TYPE_INFO: Record<PushType, { icon: string; label: string; description: string; audience: string }> = {
  message: {
    icon: "💬",
    label: "Nachrichten",
    description: "Nachricht vom Einteiler",
    audience: "Empfänger der Nachricht",
  },
  assignment: {
    icon: "📅",
    label: "Einteilung geändert",
    description: "Die eigene Einteilung für heute oder die nächsten 7 Tage wurde geändert (gesammelt, ca. 2 Minuten nach der letzten Änderung)",
    audience: "Mitarbeiter mit Login",
  },
  absence: {
    icon: "🏖️",
    label: "Abwesenheit eingetragen",
    description: "Für den Mitarbeiter wurde eine Abwesenheit eingetragen, geändert oder gelöscht",
    audience: "Mitarbeiter mit Login",
  },
  daily: {
    icon: "🌙",
    label: "Tagesvorschau",
    description: "Jeden Abend die Einteilung für den nächsten Arbeitstag",
    audience: "Mitarbeiter mit Login",
  },
  distribution: {
    icon: "🚩",
    label: "Verteiler-Fixtermine",
    description: "Morgens: Verteiler, die heute oder in den nächsten 3 Tagen raus müssen",
    audience: "Benutzer mit Zugriff auf den Verteilerbau",
  },
  vehicle: {
    icon: "🚐",
    label: "Fahrzeug-Fristen",
    description: "Morgens: TÜV oder Service in 30, 14, 7 oder 1 Tag(en) fällig, heute fällig, montags auch Überfälliges",
    audience: "Admins und Einteiler",
  },
  system: {
    icon: "⚠️",
    label: "Systemfehler",
    description: "Automatische Sicherung oder Aufräumen fehlgeschlagen",
    audience: "Admins",
  },
};

export function isPushType(v: unknown): v is PushType {
  return typeof v === "string" && (PUSH_TYPES as readonly string[]).includes(v);
}

/** "a,b,c" -> gültige Arten */
export function parsePushTypes(v: string | null | undefined): PushType[] {
  return (v ?? "").split(",").map((s) => s.trim()).filter(isPushType);
}

/** Bekannte Push-Dienste der Browser – andere Adressen werden nicht angenommen (Schutz vor Missbrauch des Servers) */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", "push.apple.com", "notify.windows.com"];

export function isAllowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  // nur für automatische Tests: beliebige Empfänger zulassen
  if (process.env.PUSH_ALLOW_ANY_ENDPOINT === "1") return url.protocol === "https:" || url.protocol === "http:";
  if (url.protocol !== "https:" || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => host === h || host.endsWith("." + h));
}
