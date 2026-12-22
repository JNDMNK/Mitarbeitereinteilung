"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { AdminMenuItem } from "@/lib/navigation";
import { api } from "@/lib/api-client";
import { APP_VERSION } from "@/lib/version";

/** Aufklappmenü in der Kopfzeile (schließt bei Klick daneben, Escape und Seitenwechsel) */
function Dropdown({
  button,
  buttonClass,
  buttonLabel,
  align = "left",
  children,
}: {
  button: React.ReactNode;
  buttonClass: string;
  buttonLabel?: string;
  align?: "left" | "right";
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-controls={id} aria-haspopup="true" aria-label={buttonLabel} onClick={() => setOpen((o) => !o)} className={buttonClass}>
        {button}
      </button>
      {open && (
        <div
          id={id}
          className={`absolute top-full z-50 mt-1 min-w-56 rounded-xl bg-white py-1.5 text-slate-900 shadow-xl ring-1 ring-black/10 ${align === "right" ? "right-0" : "left-0"}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const itemClass = (active: boolean, sub?: boolean) =>
  `flex min-h-10 items-center gap-2 px-4 py-1.5 whitespace-nowrap hover:bg-slate-100 ${sub ? "pl-10 text-[15px]" : "font-semibold"} ${active ? "bg-brand-50 text-brand-800" : ""}`;

/** „Verwaltung ▾“: Stammdaten, Protokoll, Einstellungen */
export function AdminMenu({ items }: { items: AdminMenuItem[] }) {
  const pathname = usePathname();
  if (items.length === 0) return null;
  // genauester Treffer markiert (z. B. /einstellungen/system statt /einstellungen)
  const best = items.filter((i) => pathname === i.href || pathname.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  const active = !!best;
  return (
    <Dropdown
      key={pathname}
      button={
        <>
          Verwaltung <span aria-hidden className="text-xs">▾</span>
        </>
      }
      buttonClass={`rounded-lg px-1.5 py-2 text-[15px] font-semibold whitespace-nowrap lg:px-2 xl:px-3 xl:text-base ${active ? "bg-white/20 text-white" : "text-white/85 hover:bg-white/10 hover:text-white"}`}
    >
      {(close) => (
        <ul>
          {items.map((i, n) => (
            <li key={i.href} className={!i.sub && n > 0 ? "mt-1 border-t border-line pt-1" : ""}>
              <Link href={i.href} onClick={close} aria-current={best?.href === i.href ? "page" : undefined} className={itemClass(best?.href === i.href, i.sub)}>
                <span aria-hidden>{i.icon}</span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dropdown>
  );
}

/** Aufklappmenü für zusammengehörende Bereiche, z. B. „Aufträge ▾“ (Verteilerbau, Zeichnerin) */
export function GroupMenu({ label, items }: { label: string; items: { href: string; label: string; icon: string }[] }) {
  const pathname = usePathname();
  const best = items.filter((i) => pathname === i.href || pathname.startsWith(i.href + "/"))[0];
  return (
    <Dropdown
      key={pathname}
      button={
        <>
          {label} <span aria-hidden className="text-xs">▾</span>
        </>
      }
      buttonClass={`rounded-lg px-1.5 py-2 text-[15px] font-semibold whitespace-nowrap lg:px-2 xl:px-3 xl:text-base ${best ? "bg-white/20 text-white" : "text-white/85 hover:bg-white/10 hover:text-white"}`}
    >
      {(close) => (
        <ul>
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} onClick={close} aria-current={best?.href === i.href ? "page" : undefined} className={itemClass(best?.href === i.href)}>
                <span aria-hidden>{i.icon}</span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dropdown>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** Benutzer-Menü rechts oben: Konto, Benachrichtigungen, Abmelden */
export function UserMenu({ name, role }: { name: string; role: string }) {
  const pathname = usePathname();
  async function logout() {
    try {
      if ("caches" in window) await caches.delete("einteilung-mine").catch(() => false);
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
  }
  return (
    <Dropdown
      key={pathname}
      align="right"
      buttonLabel={`Benutzermenü: ${name}`}
      button={
        <>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold" aria-hidden>
            {initials(name)}
          </span>
          <span className="hidden text-left leading-tight xl:block">
            <span className="block max-w-48 truncate font-semibold">{name}</span>
            <span className="block text-xs text-white/80">{role}</span>
          </span>
          <span aria-hidden className="text-xs">▾</span>
        </>
      }
      buttonClass={`flex min-h-11 items-center gap-2 rounded-lg px-1.5 hover:bg-white/10 xl:px-2 ${pathname.startsWith("/konto") ? "bg-white/20" : ""}`}
    >
      {(close) => (
        <>
          <div className="border-b border-line px-4 pt-1 pb-2">
            <p className="font-semibold">{name}</p>
            <p className="text-sm text-muted">{role}</p>
          </div>
          <ul className="py-1">
            <li>
              <Link href="/konto" onClick={close} className={itemClass(pathname === "/konto")}>
                <span aria-hidden>⚙️</span> Mein Konto
              </Link>
            </li>
            <li>
              <Link href="/konto#benachrichtigungen" onClick={close} className={itemClass(false)}>
                <span aria-hidden>🔔</span> Benachrichtigungen
              </Link>
            </li>
            <li className="mt-1 border-t border-line pt-1">
              <button type="button" onClick={logout} className={`${itemClass(false)} w-full text-red-800`}>
                <span aria-hidden>🚪</span> Abmelden
              </button>
            </li>
            <li className="px-3 pt-1 text-xs text-muted">Version {APP_VERSION}</li>
          </ul>
        </>
      )}
    </Dropdown>
  );
}
