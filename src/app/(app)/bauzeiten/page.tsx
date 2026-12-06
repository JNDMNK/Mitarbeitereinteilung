import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { rangeFromParams } from "@/lib/gantt-range";
import { todayIso } from "@/lib/dates";
import { requirePagePermission } from "@/server/page-auth";
import { getSiteTimeline } from "@/server/services/site-timeline";
import { listManagers } from "@/server/services/masterdata/sites";
import { SiteTimeline } from "./site-timeline";

export const metadata: Metadata = { title: "Bauzeitenplan" };

export default async function SiteTimelinePage({ searchParams }: { searchParams: Promise<{ von?: string; monate?: string }> }) {
  await requirePagePermission("masterdata.edit");
  const sp = await searchParams;
  const today = todayIso();
  const { from, to, months } = rangeFromParams(sp, today);
  const [sites, managers] = await Promise.all([getSiteTimeline(from, to), listManagers()]);

  return (
    <>
      <LiveRefresh scopes={["masterdata", "planning"]} />
      <PageHeader title="Bauzeitenplan" description="Baustellen mit hinterlegtem Zeitraum im Überblick. Punkte im Balken = Tage, an denen eingeteilt ist." />
      <SiteTimeline sites={sites} managers={managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, color: m.color }))} from={from} to={to} months={months} today={today} />
    </>
  );
}
