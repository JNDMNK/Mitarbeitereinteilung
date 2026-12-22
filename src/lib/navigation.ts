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
  /** am Computer im Menü „Verwaltung ▾“ statt als eigener Menüpunkt */
  admin?: boolean;
  /** zusätzlich zur Rolle: Freigabe am Benutzer nötig */
  feature?: "distributions" | "drawings" | "manager";
  /** am Computer mit den anderen Punkten der Gruppe unter „Aufträge ▾“ (bei nur einem Punkt: normaler Menüpunkt) */
  group?: "orders";
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/meine-einteilung", label: "Meine Einteilung", short: "Meine", permission: "planning.view", icon: "👤" },
  { href: "/meine-baustellen", label: "Meine Baustellen", short: "Baustellen", permission: "planning.view", icon: "👷", feature: "manager" },
  { href: "/planung", label: "Planung", short: "Planung", permission: "planning.view", icon: "📅" },
  { href: "/nachrichten", label: "Nachrichten", short: "Nachrichten", permission: "planning.view", icon: "💬", desktopIcon: true },
  { href: "/bauzeiten", label: "Bauzeiten", short: "Bauzeit", permission: "masterdata.edit", icon: "📊" },
  { href: "/verteilerbau", label: "Verteilerbau", short: "Verteiler", permission: "planning.view", icon: "⚡", feature: "distributions", group: "orders" },
  { href: "/zeichnerin", label: "Zeichnerin", short: "Zeichnen", permission: "planning.view", icon: "📐", feature: "drawings", group: "orders" },
  { href: "/abwesenheiten", label: "Abwesenheiten", short: "Abwesend", permission: "absences.view", icon: "🏖️" },
  { href: "/stammdaten", label: "Stammdaten", short: "Daten", permission: "masterdata.edit", icon: "🗂️", admin: true },
  { href: "/protokoll", label: "Protokoll", short: "Protokoll", permission: "audit.view", icon: "📜", desktopOnly: true, admin: true },
  { href: "/einstellungen", label: "Einstellungen", short: "Admin", permission: "admin.settings", icon: "🛠️", admin: true },
];

export type AdminMenuItem = { href: string; label: string; icon: string; permission: Permission; sub?: boolean };

/** Inhalt von „Verwaltung ▾“ (Computer) */
export const ADMIN_MENU: AdminMenuItem[] = [
  { href: "/stammdaten", label: "Stammdaten", icon: "🗂️", permission: "masterdata.edit" },
  { href: "/stammdaten/mitarbeiter", label: "Mitarbeiter", icon: "👥", permission: "masterdata.edit", sub: true },
  { href: "/stammdaten/baustellen", label: "Baustellen", icon: "🏗️", permission: "masterdata.edit", sub: true },
  { href: "/stammdaten/fahrzeuge", label: "Fahrzeuge", icon: "🚐", permission: "masterdata.edit", sub: true },
  { href: "/stammdaten/benutzer", label: "Benutzer", icon: "🔑", permission: "admin.users", sub: true },
  { href: "/protokoll", label: "Protokoll", icon: "📜", permission: "audit.view" },
  { href: "/einstellungen", label: "Einstellungen", icon: "🛠️", permission: "admin.settings" },
  { href: "/einstellungen/system", label: "System-Status", icon: "🩺", permission: "admin.settings", sub: true },
];
