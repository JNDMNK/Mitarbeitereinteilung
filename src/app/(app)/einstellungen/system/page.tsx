import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requirePagePermission } from "@/server/page-auth";
import { getSystemStatus } from "@/server/system/status";
import { SystemDashboard } from "./system-dashboard";

export const metadata: Metadata = { title: "System-Status" };
export const dynamic = "force-dynamic";

export default async function SystemPage() {
  const session = await requirePagePermission("admin.settings");
  const h = await headers();
  const status = await getSystemStatus({
    host: h.get("x-forwarded-host") ?? h.get("host"),
    proto: h.get("x-forwarded-proto"),
    forwardedFor: !!h.get("x-forwarded-for"),
  });
  return (
    <>
      <Link href="/einstellungen" className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700">
        ← Einstellungen
      </Link>
      <PageHeader title="🩺 System-Status" description="Server, Datenbank, Datensicherung, Benutzer und Konfiguration auf einen Blick" />
      <SystemDashboard status={JSON.parse(JSON.stringify(status))} ownUserId={session.user.id} />
    </>
  );
}
