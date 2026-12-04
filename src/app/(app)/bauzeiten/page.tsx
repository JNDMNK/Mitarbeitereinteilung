import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { rangeFromParams } from "@/lib/gantt-range";
import { todayIso } from "@/lib/dates";
import { requirePagePermission } from "@/server/page-auth";
import { getSiteTimeline } from "@/server/services/site-timeline";
import { SiteTimeline } from "./site-timeline";

export const metadata: Metadata = { title: "Bauzeitenplan" };

export default async function SiteTimelinePage({ searchParams }: { searchParams: Promise<{ von?: string; monate?: string }> }) {
  await requirePagePermission("masterdata.edit");
  const sp = await searchParams;
  const today = todayIso();
  const { from, to, months } = rangeFromParams(sp, today);
  const sites = await getSiteTimeline(from, to);

  return (
    <>
      <LiveRefresh scopes={["masterdata", "planning"]} />
      <PageHeader title="Bauzeitenplan" description="Baustellen mit hinterlegtem Zeitraum im Überblick. Punkte im Balken = Tage, an denen eingeteilt ist." />
      <SiteTimeline sites={sites} from={from} to={to} months={months} today={today} />
    </>
  );
}
