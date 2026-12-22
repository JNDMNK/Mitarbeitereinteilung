"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { AdminMenuItem, NavItem } from "@/lib/navigation";
import { AdminMenu, GroupMenu } from "./header-menus";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

/** kleine Zahl am Menüpunkt (z. B. ungelesene Nachrichten) */
function Badge({ n, className = "" }: { n: number | undefined; className?: string }) {
  if (!n) return null;
  return (
    <span className={`inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] leading-5 font-bold text-white ring-2 ring-white ${className}`} aria-label={`${n} ungelesen`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function DesktopNav({ items, badges = {}, adminMenu = [] }: { items: NavItem[]; badges?: Record<string, number>; adminMenu?: AdminMenuItem[] }) {
  const pathname = usePathname();
  // mehrere Verwaltungs-Bereiche → zusammen unter „Verwaltung ▾“
  const adminCount = items.filter((i) => i.admin).length;
  // mehrere Auftrags-Bereiche (Verteilerbau, Zeichnerin) → zusammen unter „Aufträge ▾“
  const orders = items.filter((i) => i.group === "orders");
  const grouped = orders.length > 1;
  return (
    <nav className="hidden shrink-0 items-center gap-0.5 md:flex xl:gap-1" aria-label="Hauptnavigation">
      {items.filter((i) => !i.desktopIcon && !(i.admin && adminCount > 1) && !(grouped && i.group === "orders")).map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(pathname, item.href) ? "page" : undefined}
          className={`rounded-lg px-1.5 py-2 text-[15px] lg:px-2 font-semibold whitespace-nowrap xl:px-3 xl:text-base ${
            isActive(pathname, item.href) ? "bg-white/20 text-white" : "text-white/85 hover:bg-white/10 hover:text-white"
          }`}
        >
          <span className="lg:hidden">{item.short}</span>
          <span className="hidden lg:inline">{item.label}</span>
          <Badge n={badges[item.href]} className="ml-1 ring-0" />
        </Link>
      ))}
      {grouped && <GroupMenu label="Aufträge" items={orders.map((i) => ({ href: i.href, label: i.label, icon: i.icon }))} />}
      {adminCount > 1 && <AdminMenu items={adminMenu} />}
    </nav>
  );
}

/** Symbol-Links rechts oben (Computer), z. B. Nachrichten mit Zähler */
export function DesktopIconLinks({ items, badges = {} }: { items: NavItem[]; badges?: Record<string, number> }) {
  const pathname = usePathname();
  return (
    <>
      {items
        .filter((i) => i.desktopIcon)
        .map((item) => (
          <Link
            key={item.href}
            href={item.href}
            title={item.label}
            aria-label={item.label}
            aria-current={isActive(pathname, item.href) ? "page" : undefined}
            className={`relative hidden min-h-11 min-w-11 items-center justify-center rounded-lg text-xl md:flex ${isActive(pathname, item.href) ? "bg-white/20" : "hover:bg-white/10"}`}
          >
            <span aria-hidden>{item.icon}</span>
            <Badge n={badges[item.href]} className="absolute top-0.5 right-0 ring-brand-700" />
          </Link>
        ))}
    </>
  );
}

/** Reihenfolge, in der Bereiche einen festen Platz unten bekommen (der Rest landet unter „Mehr“) */
const MOBILE_PRIORITY = ["/meine-einteilung", "/meine-baustellen", "/planung", "/nachrichten", "/abwesenheiten", "/stammdaten", "/verteilerbau", "/zeichnerin", "/bauzeiten", "/einstellungen", "/konto"];
const MAX_TABS = 5;

/** Untere Tab-Leiste auf dem Smartphone: höchstens 5 große Tabs, weitere Bereiche unter „Mehr“ */
export function MobileNav({ items, badges = {} }: { items: NavItem[]; badges?: Record<string, number> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const all = [...items.filter((i) => !i.desktopOnly), { href: "/konto", label: "Konto", short: "Konto", icon: "⚙️", permission: "planning.view" as const }];
  const rank = (href: string) => {
    const r = MOBILE_PRIORITY.indexOf(href);
    return r === -1 ? 99 : r;
  };
  const sorted = [...all].sort((a, b) => rank(a.href) - rank(b.href));
  const fits = sorted.length <= MAX_TABS;
  const main = fits ? all : sorted.slice(0, MAX_TABS - 1);
  const more = fits ? [] : all.filter((i) => !main.includes(i));
  const moreActive = more.some((i) => isActive(pathname, i.href));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const moreBadge = more.reduce((n, i) => n + (badges[i.href] ?? 0), 0);
  const tab = (active: boolean, icon: string, label: string, badge?: number) => (
    <>
      <span className={`relative rounded-full px-4 py-0.5 text-xl leading-tight ${active ? "bg-brand-50" : ""}`} aria-hidden>
        {icon}
        <Badge n={badge} className="absolute -top-1 right-0" />
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </>
  );
  const tabClass = (active: boolean) =>
    `flex min-h-15 w-full flex-col items-center justify-center gap-0.5 text-xs font-semibold ${active ? "text-brand-700" : "text-muted"}`;

  return (
    <>
      {open && (
        <div className="no-print fixed inset-0 z-30 md:hidden" role="dialog" aria-modal="true" aria-label="Weitere Bereiche">
          <button type="button" className="absolute inset-0 bg-black/45" aria-label="Schließen" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-[calc(3.75rem_+_max(0.25rem,calc(env(safe-area-inset-bottom)_-_0.75rem)))] rounded-t-2xl bg-white px-4 pt-2 pb-4 shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden />
            <p className="mb-2 text-sm font-semibold text-muted">Weitere Bereiche</p>
            <ul className="grid grid-cols-3 gap-2.5">
              {more.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex h-21 flex-col items-center justify-center gap-1.5 rounded-xl border text-center text-sm font-semibold ${
                        active ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line bg-slate-50 active:bg-slate-100"
                      }`}
                    >
                      <span className="relative text-2xl" aria-hidden>
                        {item.icon}
                        <Badge n={badges[item.href]} className="absolute -top-1 -right-4" />
                      </span>
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      <nav
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white pr-[env(safe-area-inset-right)] pb-[max(0.25rem,calc(env(safe-area-inset-bottom)_-_0.75rem))] pl-[env(safe-area-inset-left)] md:hidden"
        aria-label="Hauptnavigation"
      >
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${main.length + (more.length ? 1 : 0)}, minmax(0, 1fr))` }}>
          {main.map((item) => {
            const active = !open && isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link href={item.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={tabClass(active)}>
                  {tab(active, item.icon, item.short, badges[item.href])}
                </Link>
              </li>
            );
          })}
          {more.length > 0 && (
            <li>
              <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={tabClass(open || moreActive)}>
                {tab(open || moreActive, open ? "✕" : "☰", "Mehr", open ? 0 : moreBadge)}
              </button>
            </li>
          )}
        </ul>
      </nav>
    </>
  );
}
