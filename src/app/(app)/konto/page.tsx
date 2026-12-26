import type { Metadata } from "next";
import { APP_VERSION } from "@/lib/version";
import { ChangePasswordForm } from "@/components/change-password-form";
import { LogoutButton } from "@/components/logout-button";
import { InstallApp } from "@/components/install-app";
import { PageHeader } from "@/components/page-header";
import { ROLE_LABELS } from "@/lib/roles";
import { requirePageSession } from "@/server/page-auth";
import { ThemePicker } from "@/components/theme-picker";
import { PreferencesForm } from "./preferences-form";
import { IcalPanel } from "./ical-panel";
import { getIcalToken, icalUrl } from "@/server/services/ical";
import { canSeeDistributions } from "@/lib/distributions";
import { parsePushTypes, type PushType } from "@/lib/push-types";
import { db } from "@/server/db";
import { PushPanel } from "./push-panel";

export const metadata: Metadata = { title: "Mein Konto" };

export default async function AccountPage() {
  const { user } = await requirePageSession();
  const [token, settings, devices, me] = await Promise.all([
    user.employeeId ? getIcalToken(user.id) : null,
    db.appSettings.findUnique({ where: { id: 1 }, select: { pushEnabled: true, pushTypes: true } }),
    db.pushSubscription.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, endpoint: true, device: true, createdAt: true, lastOkAt: true } }),
    db.user.findUnique({ where: { id: user.id }, select: { pushMuted: true } }),
  ]);
  // nur Arten, die für diesen Benutzer überhaupt in Frage kommen
  const relevant = (t: PushType) =>
    t === "message" || (t === "system" ? user.role === "ADMIN" : t === "vehicle" ? user.role === "ADMIN" || user.role === "PLANNER" : t === "distribution" ? canSeeDistributions(user) : !!user.employeeId);
  const pushTypes = parsePushTypes(settings?.pushTypes).filter(relevant);
  return (
    <>
      <PageHeader title="Mein Konto" />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-line">
          <h2 className="mb-3 text-lg font-bold">Angemeldet als</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">Benutzer</dt>
            <dd className="font-semibold">{user.username}</dd>
            <dt className="text-muted">Rolle</dt>
            <dd className="font-semibold">{ROLE_LABELS[user.role]}</dd>
            {user.employee && (
              <>
                <dt className="text-muted">Mitarbeiter</dt>
                <dd className="font-semibold">
                  {user.employee.firstName} {user.employee.lastName} ({user.employee.shortName})
                </dd>
              </>
            )}
          </dl>
          <h2 className="mb-3 mt-6 text-lg font-bold">Ansicht</h2>
          <PreferencesForm hideWeekends={user.hideWeekends} hideHolidays={user.hideHolidays} />
          <div className="mt-3">
            <ThemePicker />
          </div>
          <h2 className="mb-3 mt-6 text-lg font-bold">App auf dem Handy</h2>
          <InstallApp />
          <div className="mt-6">
            <LogoutButton />
          </div>
        </section>
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-line">
          <h2 className="mb-3 text-lg font-bold">Passwort ändern</h2>
          <ChangePasswordForm />
        </section>
        <section id="benachrichtigungen" className="scroll-mt-20 rounded-xl bg-white p-5 shadow-sm ring-1 ring-line lg:col-span-2">
          <h2 className="mb-3 text-lg font-bold">🔔 Benachrichtigungen</h2>
          <PushPanel
            enabled={!!settings?.pushEnabled}
            types={pushTypes}
            muted={parsePushTypes(me?.pushMuted)}
            devices={devices.map((d) => ({ ...d, createdAt: d.createdAt.toISOString(), lastOkAt: d.lastOkAt?.toISOString() ?? null }))}
          />
        </section>
        {user.employeeId && (
          <section id="kalender" className="scroll-mt-20 rounded-xl bg-white p-5 shadow-sm ring-1 ring-line lg:col-span-2">
            <h2 className="mb-3 text-lg font-bold">Kalender-Abo</h2>
            <IcalPanel initialUrl={token ? icalUrl(token) : null} />
          </section>
        )}
      </div>
      <p className="mt-6 text-center text-sm text-muted">Mitarbeitereinteilung · Version {APP_VERSION}</p>
    </>
  );
}
