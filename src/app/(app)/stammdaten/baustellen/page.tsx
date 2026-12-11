import { getSettings } from "@/server/services/settings";
import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/masterdata/shared";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { requirePagePermission } from "@/server/page-auth";
import { listManagers, listSites } from "@/server/services/masterdata/sites";
import { SiteAdmin } from "./site-admin";

export const metadata: Metadata = { title: "Baustellen" };

export default async function SitesPage({ searchParams }: { searchParams: Promise<{ bearbeiten?: string }> }) {
  const session = await requirePagePermission("masterdata.edit");
  const settings = await getSettings();
  const [sites, managers] = await Promise.all([listSites(), listManagers()]);
  const { bearbeiten } = await searchParams;
  return (
    <>
      <LiveRefresh scopes={["masterdata"]} />
      <BackLink />
      <PageHeader
        title="Baustellen"
        actions={
          <Link href="/stammdaten/baustellen/import" className="flex min-h-11 items-center rounded-lg border border-line bg-white px-4 font-semibold hover:bg-slate-50">
            📥 Import aus ERP
          </Link>
        }
      />
      <SiteAdmin autoDeleteDays={settings.autoDeleteSiteDays} sites={sites} isAdmin={session.user.role === "ADMIN"} editId={bearbeiten} managers={managers} />
    </>
  );
}
