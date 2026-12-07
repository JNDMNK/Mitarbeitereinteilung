import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { DesktopIconLinks, DesktopNav, MobileNav } from "@/components/app-nav";
import { LogoutButton } from "@/components/logout-button";
import { MainContainer } from "@/components/main-container";
import { NAV_ITEMS } from "@/lib/navigation";
import { canSeeDistributions } from "@/lib/distributions";
import { can, ROLE_LABELS } from "@/lib/roles";
import { db } from "@/server/db";
import { requirePageSession } from "@/server/page-auth";
import { logoUrl } from "@/server/services/settings";
import { unreadCount } from "@/server/services/messages";
import { LiveRefresh } from "@/components/live/live-refresh";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession();
  const { user } = session;
  // Monitor-Benutzer sehen ausschließlich die Anzeige
  if (user.role === "DISPLAY") redirect("/anzeige");
  const items = NAV_ITEMS.filter(
    (i) =>
      can(user.role, i.permission) &&
      (i.href !== "/meine-einteilung" || (user.employeeId && user.employee?.showMyPlanning !== false)) &&
      (i.feature !== "distributions" || canSeeDistributions(user)) &&
      // nur für Meister (verknüpfter Mitarbeiter mit Ausbildungsstand Meister)
      (i.feature !== "manager" || user.employee?.qualification === "MEISTER"),
  );
  const [settings, unread] = await Promise.all([
    db.appSettings.findUnique({ where: { id: 1 }, select: { companyName: true, logoFile: true } }),
    unreadCount(user.id),
  ]);
  const badges = { "/nachrichten": unread };
  const displayName = user.employee ? `${user.employee.firstName} ${user.employee.lastName}` : user.username;

  return (
    <div className="min-h-dvh pb-[calc(4.5rem_+_env(safe-area-inset-bottom))] md:pb-0">
      <meta name="csrf-token" content={session.csrfToken} />
      <header className="no-print sticky top-0 z-30 bg-brand-700 pt-[env(safe-area-inset-top)] text-white shadow">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-4 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] md:px-6">
          <Link href="/" className="min-w-0 md:shrink-0 2xl:shrink">
            <Brand companyName={settings?.companyName ?? "Einteilung"} logoUrl={logoUrl(settings?.logoFile ?? null)} />
          </Link>
          <DesktopNav items={items} badges={badges} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <DesktopIconLinks items={items} badges={badges} />
            <Link href="/konto" className="hidden rounded-lg px-3 py-2 text-right leading-tight hover:bg-white/10 xl:block">
              <span className="block font-semibold">{displayName}</span>
              <span className="block text-xs text-white/80">{ROLE_LABELS[user.role]}</span>
            </Link>
            <span className="text-sm text-white/85 md:hidden">{displayName}</span>
            <Link href="/konto" className="hidden min-h-11 min-w-11 items-center justify-center rounded-lg text-xl hover:bg-white/10 md:flex xl:hidden" title={`Konto: ${displayName}`} aria-label="Konto">
              ⚙️
            </Link>
            <div className="hidden xl:block">
              <LogoutButton variant="ghost" className="text-white hover:bg-white/10" />
            </div>
          </div>
        </div>
      </header>
      <MainContainer>{children}</MainContainer>
      <MobileNav items={items} badges={badges} />
      {/* neue Nachrichten: Zähler im Menü aktualisieren */}
      <LiveRefresh scopes={["messages"]} fallbackMs={300_000} />
    </div>
  );
}
