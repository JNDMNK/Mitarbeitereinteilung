import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { canOrderDrawings, canSeeDrawings } from "@/lib/drawings";
import { todayIso } from "@/lib/dates";
import { requirePageSession } from "@/server/page-auth";
import { listDrawings } from "@/server/services/drawings";
import { DrawingBoard } from "./drawing-board";

export const metadata: Metadata = { title: "Zeichnerin" };

export default async function DrawingPage() {
  const { user } = await requirePageSession();
  if (!canSeeDrawings(user)) redirect("/");
  const canOrder = canOrderDrawings(user);
  const tasks = await listDrawings(user);

  return (
    <>
      <LiveRefresh scopes={["drawings"]} />
      <PageHeader
        title="Zeichnerin"
        description={canOrder ? "Aufträge für die Zeichnerin: Projekt, Aufgabe, Termin, Wichtigkeit und Dateipfad." : "Aufträge der Meister – Status und Notiz per Antippen ändern."}
      />
      <DrawingBoard
        tasks={tasks.map((t) => ({
          ...t,
          doneAt: t.doneAt?.toISOString() ?? null,
          updatedAt: t.updatedAt.toISOString(),
          createdAt: t.createdAt.toISOString(),
          createdByName: t.createdBy ? (t.createdBy.employee ? `${t.createdBy.employee.firstName} ${t.createdBy.employee.lastName}` : t.createdBy.username) : null,
        }))}
        canOrder={canOrder}
        today={todayIso()}
      />
    </>
  );
}
