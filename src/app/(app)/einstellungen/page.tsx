import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requirePagePermission } from "@/server/page-auth";
import { getSettings, logoUrl } from "@/server/services/settings";
import { backupLabel, listBackups } from "@/server/services/backup";
import { BackupPanel } from "./backup-panel";
import { CleanupForm, LogoForm, SettingsForm } from "./settings-forms";
import { PushSettingsForm } from "./push-settings-form";
import { db } from "@/server/db";
import { parsePushTypes } from "@/lib/push-types";
import { defaultSubject, pushStats } from "@/server/push/push";

export const metadata: Metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  await requirePagePermission("admin.settings");
  const [s, backups, devices, pushUsers] = await Promise.all([
    getSettings(),
    listBackups(),
    db.pushSubscription.count(),
    db.pushSubscription.groupBy({ by: ["userId"] }).then((r) => r.length),
  ]);
  const ps = pushStats();
  return (
    <>
      <PageHeader
        title="Einstellungen"
        description="Firma, Logo, Standard-Arbeitszeit, automatisches Löschen, Push-Benachrichtigungen und Datensicherung"
        actions={
          <Link href="/einstellungen/system" className="flex min-h-11 items-center gap-2 rounded-lg bg-brand-700 px-4 font-semibold text-white hover:bg-brand-800">
            🩺 System-Status
          </Link>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-line">
          <h2 className="mb-4 text-lg font-bold">Allgemein</h2>
          <SettingsForm
            version={s.version}
            companyName={s.companyName}
            defaultStartMin={s.defaultStartMin}
            defaultEndMin={s.defaultEndMin}
            weekCrews={s.weekCrews}
          />
        </section>
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-line">
          <h2 className="mb-4 text-lg font-bold">Firmenlogo</h2>
          <LogoForm logoUrl={logoUrl(s.logoFile)} />
        </section>
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-line lg:col-span-2">
          <h2 className="mb-4 text-lg font-bold">Automatisches Löschen</h2>
          <CleanupForm
            version={s.version}
            autoDeleteSiteDays={s.autoDeleteSiteDays}
            autoDeleteEmployeeDays={s.autoDeleteEmployeeDays}
            autoDeleteVehicleDays={s.autoDeleteVehicleDays}
            planningRetentionYears={s.planningRetentionYears}
            absenceRetentionYears={s.absenceRetentionYears}
            auditRetentionYears={s.auditRetentionYears}
            lastVacuumAt={s.lastVacuumAt ? s.lastVacuumAt.toISOString() : null}
          />
        </section>
        <section id="push" className="scroll-mt-20 rounded-xl bg-white p-5 shadow-sm ring-1 ring-line lg:col-span-2">
          <h2 className="mb-4 text-lg font-bold">🔔 Push-Benachrichtigungen</h2>
          <PushSettingsForm
            pushEnabled={s.pushEnabled}
            pushTypes={parsePushTypes(s.pushTypes)}
            pushDailyHour={s.pushDailyHour}
            vapidSubject={s.vapidSubject}
            defaultSubject={defaultSubject()}
            stats={{ devices, users: pushUsers, sent: ps.sent, failed: ps.failed, lastError: ps.lastError }}
          />
        </section>
        <section id="sicherung" className="scroll-mt-20 rounded-xl bg-white p-5 shadow-sm ring-1 ring-line lg:col-span-2">
          <h2 className="mb-4 text-lg font-bold">Datensicherung</h2>
          <BackupPanel files={backups.map((b) => ({ ...b, label: backupLabel(b.name) }))} />
        </section>
      </div>
    </>
  );
}
