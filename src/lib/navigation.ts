import type { Permission } from "./roles";

export type NavItem = {
  href: string;
  label: string;
  short: string;
  permission: Permission;
  icon: string;
  desktopOnly?: boolean;
  /** am Computer als Symbol rechts oben statt als Menütext */
  desktopIcon?: boolean;
  /** zusätzlich zur Rolle: Freigabe am Benutzer nötig */
  feature?: "distributions" | "manager";
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/meine-einteilung", label: "Meine Einteilung", short: "Meine", permission: "planning.view", icon: "👤" },
  { href: "/meine-baustellen", label: "Meine Baustellen", short: "Baustellen", permission: "planning.view", icon: "👷", feature: "manager" },
  { href: "/planung", label: "Planung", short: "Planung", permission: "planning.view", icon: "📅" },
  { href: "/nachrichten", label: "Nachrichten", short: "Nachrichten", permission: "planning.view", icon: "💬", desktopIcon: true },
  { href: "/bauzeiten", label: "Bauzeiten", short: "Bauzeit", permission: "masterdata.edit", icon: "📊" },
  { href: "/verteilerbau", label: "Verteilerbau", short: "Verteiler", permission: "planning.view", icon: "⚡", feature: "distributions" },
  { href: "/abwesenheiten", label: "Abwesenheiten", short: "Abwesend", permission: "absences.view", icon: "🏖️" },
  { href: "/stammdaten", label: "Stammdaten", short: "Daten", permission: "masterdata.edit", icon: "🗂️" },
  { href: "/protokoll", label: "Protokoll", short: "Protokoll", permission: "audit.view", icon: "📜", desktopOnly: true },
  { href: "/einstellungen", label: "Einstellungen", short: "Admin", permission: "admin.settings", icon: "🛠️" },
];
