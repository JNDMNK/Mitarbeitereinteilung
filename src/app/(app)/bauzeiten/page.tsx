import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { addDays, addMonths, monthStart, todayIso } from "@/lib/dates";
import { requirePagePermission } from "@/server/page-auth";
import { getSiteTimeline } from "@/server/services/site-timeline";
import { SiteTimeline, type MonthsOption } from "./site-timeline";

export const metadata: Metadata = { title: "Bauzeitenplan" };

const MONTH_OPTIONS = [1, 3, 6, 12] as const;

export default async function SiteTimelinePage({ searchParams }: { searchParams: Promise<{ von?: string; monate?: string }> }) {
  await requirePagePermission("masterdata.edit");
  const sp = await searchParams;
  const today = todayIso();
  const months = (MONTH_OPTIONS as readonly number[]).includes(Number(sp.monate)) ? (Number(sp.monate) as MonthsOption) : 3;
  // Standard: ab dem Vormonat, damit gerade laufende Baustellen mit Vorlauf sichtbar sind
  const from = /^\d{4}-\d{2}$/.test(sp.von ?? "") ? `${sp.von}-01` : months >= 3 ? addMonths(monthStart(today), -1) : monthStart(today);
  const to = addDays(addMonths(from, months), -1);
  const sites = await getSiteTimeline(from, to);

  return (
    <>
      <LiveRefresh scopes={["masterdata", "planning"]} />
      <PageHeader title="Bauzeitenplan" description="Baustellen mit hinterlegtem Zeitraum im Überblick. Punkte im Balken = Tage, an denen eingeteilt ist." />
      <SiteTimeline sites={sites} from={from} to={to} months={months} today={today} />
    </>
  );
}
