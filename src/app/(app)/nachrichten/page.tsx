import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live/live-refresh";
import { PageHeader } from "@/components/page-header";
import { isIsoDate, todayIso } from "@/lib/dates";
import { can } from "@/lib/roles";
import { requirePagePermission } from "@/server/page-auth";
import { listInbox, listSent, MESSAGE_MAX, recipientOptions } from "@/server/services/messages";
import { Composer } from "./composer";
import { listTemplates } from "@/server/services/message-templates";
import { db } from "@/server/db";
import { Inbox } from "./inbox";
import { SentList } from "./sent-list";

export const metadata: Metadata = { title: "Nachrichten" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ datum?: string; gruppe?: string; an?: string; mitarbeiter?: string; text?: string }> }) {
  const { user } = await requirePagePermission("planning.view");
  const sp = await searchParams;
  const canSend = can(user.role, "messages.send");
  const date = isIsoDate(sp.datum) ? sp.datum : todayIso();
  // aus der Planung: Mitarbeiter -> Logins (ohne Login nicht erreichbar)
  const empIds = canSend && sp.mitarbeiter ? sp.mitarbeiter.split(",").slice(0, 200) : [];
  const [empUsers, empNames] = empIds.length
    ? await Promise.all([
        db.user.findMany({ where: { employeeId: { in: empIds }, active: true, role: { not: "DISPLAY" } }, select: { id: true, employeeId: true } }),
        db.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, firstName: true, lastName: true } }),
      ])
    : [[], []];
  const reachable = new Set(empUsers.map((u) => u.employeeId));
  const unreachable = empNames.filter((e) => !reachable.has(e.id)).map((e) => `${e.firstName} ${e.lastName}`);
  const presetIds = [...(sp.an ? sp.an.split(",").slice(0, 200) : []), ...empUsers.map((u) => u.id)];
  const [inbox, sent, recipients, templates] = await Promise.all([
    listInbox(user.id),
    canSend ? listSent(user.id) : Promise.resolve([]),
    canSend ? recipientOptions(date) : Promise.resolve([]),
    canSend ? listTemplates() : Promise.resolve([]),
  ]);

  return (
    <>
      <LiveRefresh scopes={["messages"]} />
      <PageHeader title="Nachrichten" description={canSend ? "Nachrichten an Monteure und Kollegen – mit Push aufs Handy und Lesebestätigung" : "Nachrichten vom Einteiler"} />
      {canSend ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
            <h2 className="mb-3 text-lg font-bold">✏️ Neue Nachricht</h2>
            <Composer
              key={`${date}-${sp.gruppe ?? ""}-${sp.an ?? ""}-${sp.mitarbeiter ?? ""}`}
              date={date}
              recipients={recipients}
              selfId={user.id}
              max={MESSAGE_MAX}
              preset={sp.gruppe === "eingeteilt" ? "planned" : null}
              presetIds={presetIds}
              presetText={typeof sp.text === "string" ? sp.text.slice(0, 200) : ""}
              unreachable={unreachable}
              templates={templates}
            />
          </section>
          <div className="space-y-4">
            {inbox.length > 0 && (
              <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
                <h2 className="mb-3 text-lg font-bold">📥 Posteingang</h2>
                <Inbox items={inbox} />
              </section>
            )}
            <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
              <h2 className="mb-3 text-lg font-bold">📤 Gesendet</h2>
              <SentList items={sent} isAdmin={user.role === "ADMIN"} />
            </section>
          </div>
        </div>
      ) : (
        <section className="mx-auto max-w-2xl rounded-xl bg-white p-4 shadow-sm ring-1 ring-line md:p-5">
          <Inbox items={inbox} />
        </section>
      )}
    </>
  );
}
