import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { canEditDistributions, canSeeDistributions } from "@/lib/distributions";
import { todayIso } from "@/lib/dates";
import { rangeFromParams } from "@/lib/gantt-range";
import { db } from "@/server/db";
import { requirePageSession } from "@/server/page-auth";
import { listDistributions } from "@/server/services/distributions";
import { DistributionBoard } from "./distribution-board";

export const metadata: Metadata = { title: "Verteilerbau" };

export default async function DistributionPage({ searchParams }: { searchParams: Promise<{ von?: string; monate?: string; ansicht?: string }> }) {
  const { user } = await requirePageSession();
  if (!canSeeDistributions(user)) redirect("/");
  const canEdit = canEditDistributions(user);
  const sp = await searchParams;
  const today = todayIso();
  const range = rangeFromParams(sp, today);
  const [distributions, sites] = await Promise.all([
    listDistributions(),
    canEdit
      ? db.site.findMany({ where: { active: true, status: { not: "DONE" } }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : Promise.resolve([]),
  ]);

  return (
    <>
      <LiveRefresh scopes={["distributions"]} />
      <PageHeader
        title="Verteilerbau"
        description={canEdit ? "Verteilungen planen: Bauzeitraum, Fixtermin (bis wann sie raus müssen) und Status." : "Was als Nächstes kommt – Status per Antippen ändern."}
      />
      <DistributionBoard
        distributions={distributions.map((d) => ({ ...d, doneAt: d.doneAt?.toISOString() ?? null, updatedAt: d.updatedAt.toISOString() }))}
        sites={sites}
        canEdit={canEdit}
        today={today}
        view={sp.ansicht === "zeitstrahl" ? "timeline" : "list"}
        {...range}
      />
    </>
  );
}
