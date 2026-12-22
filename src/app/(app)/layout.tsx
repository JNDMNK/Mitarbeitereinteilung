import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { DesktopIconLinks, DesktopNav, MobileNav } from "@/components/app-nav";
import { UserMenu } from "@/components/header-menus";
import { MainContainer } from "@/components/main-container";
import { ADMIN_MENU, NAV_ITEMS } from "@/lib/navigation";
import { canSeeDistributions } from "@/lib/distributions";
import { canSeeDrawings } from "@/lib/drawings";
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
      (i.feature !== "drawings" || canSeeDrawings(user)) &&
      // nur für Meister (verknüpfter Mitarbeiter mit Ausbildungsstand Meister)
      (i.feature !== "manager" || user.employee?.qualification === "MEISTER"),
  );
  const adminMenu = ADMIN_MENU.filter((i) => can(user.role, i.permission));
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
          <Link href="/" className="min-w-0 md:shrink-0" title={settings?.companyName ?? undefined}>
            <Brand companyName={settings?.companyName ?? "Einteilung"} logoUrl={logoUrl(settings?.logoFile ?? null)} />
          </Link>
          <DesktopNav items={items} badges={badges} adminMenu={adminMenu} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <DesktopIconLinks items={items} badges={badges} />
            <span className="text-sm text-white/85 md:hidden">{displayName}</span>
            <div className="hidden md:block">
              <UserMenu name={displayName} role={ROLE_LABELS[user.role]} />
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
