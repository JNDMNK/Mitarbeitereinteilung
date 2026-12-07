"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { api } from "@/lib/api-client";
import { SITE_STATUS_LABELS, SITE_STATUSES, type SiteStatus } from "@/lib/constants";
import { formatDate, mapsUrl, todayIso } from "@/lib/dates";
import { SiteFiles, type SiteFileInfo } from "./site-files";
import { AutoDeleteTag, ColorDot, ColorField, FormActions, ListBox, matches, MessageBar, Row, str, Tag, toggleActive, Toolbar, useSave } from "@/components/masterdata/shared";

type Site = {
  id: string;
  deactivatedAt: Date | string | null;
  name: string;
  address: string | null;
  customer: string | null;
  orderNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  note: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  accessNote?: string | null;
  files?: SiteFileInfo[];
  color: string;
  managerId: string | null;
  manager?: Manager | null;
  active: boolean;
  adHoc: boolean;
  version: number;
};
export type Manager = { id: string; firstName: string; lastName: string; shortName: string; color: string | null };

const STATUS_TONE: Record<SiteStatus, "slate" | "green" | "amber"> = { PLANNED: "amber", ACTIVE: "green", DONE: "slate" };

export function SiteAdmin({
  sites,
  isAdmin = false,
  autoDeleteDays = 0,
  editId,
  managers = [],
}: {
  sites: Site[];
  /** aktive Meister zur Auswahl */
  managers?: Manager[];
  isAdmin?: boolean;
  autoDeleteDays?: number;
  /** direkt den Bearbeiten-Dialog öffnen (Link aus dem Bauzeitenplan) */
  editId?: string;
}) {
  const page = useSave();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | SiteStatus>("");
  const [showInactive, setShowInactive] = useState(false);
  const [showAdHoc, setShowAdHoc] = useState(() => !!sites.find((s) => s.id === editId)?.adHoc);
  const [editing, setEditing] = useState<Site | "new" | null>(() => sites.find((s) => s.id === editId) ?? null);
  const today = todayIso();
  const adHocCount = sites.filter((s) => s.adHoc && s.active).length;

  const filtered = useMemo(
    () =>
      sites.filter(
        (s) =>
          (showInactive || s.active) &&
          (showAdHoc || !s.adHoc) &&
          (!status || s.status === status) &&
          matches(query, s.name, s.address, s.customer, s.orderNumber, s.manager ? `${s.manager.firstName} ${s.manager.lastName}` : null),
      ),
    [sites, query, status, showInactive, showAdHoc],
  );

  return (
    <div className="space-y-4">
      <MessageBar msg={page.msg} />
      <Toolbar
        query={query}
        onQuery={setQuery}
        placeholder="Name, Adresse, Kunde, Projekt-Nr."
        showInactive={showInactive}
        onShowInactive={setShowInactive}
        onCreate={() => setEditing("new")}
        createLabel="Baustelle anlegen"
      >
        <div className="min-w-0 md:w-44">
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as "" | SiteStatus)}>
              <option value="">alle</option>
              {SITE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {SITE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5 accent-brand-600" checked={showAdHoc} onChange={(e) => setShowAdHoc(e.target.checked)} />
          freie Einträge ({adHocCount})
        </label>
      </Toolbar>

      <ListBox empty="Keine Baustellen gefunden.">
        {filtered.map((s) => {
          const ended = s.endDate && s.endDate < today && s.status !== "DONE";
          return (
            <Row
              key={s.id}
              inactive={!s.active}
              actions={
                <>
                  {s.adHoc && s.active && (
                    <Button
                      variant="secondary"
                      disabled={page.busy}
                      onClick={() =>
                        page.run(
                          () => api(`/api/sites/${s.id}`, { method: "PATCH", body: { version: s.version, adHoc: false } }),
                          `„${s.name}“ ist jetzt eine feste Baustelle.`,
                        )
                      }
                    >
                      Als feste Baustelle übernehmen
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => setEditing(s)}>
                    Bearbeiten
                  </Button>
                  <Button
                    variant={s.active ? "ghost" : "secondary"}
                    disabled={page.busy}
                    onClick={() => page.run(() => toggleActive(`/api/sites/${s.id}`, s.version, !s.active), `"${s.name}" ${s.active ? "deaktiviert" : "aktiviert"}.`)}
                  >
                    {s.active ? "Deaktivieren" : "Aktivieren"}
                  </Button>
                  {!s.active && (s.adHoc || isAdmin) && (
                    <Button
                      variant="danger"
                      disabled={page.busy}
                      onClick={() => {
                        const label = s.adHoc ? `Freien Eintrag „${s.name}“` : `Baustelle „${s.name}“`;
                        if (!confirm(`${label} endgültig löschen?\n\nAlle Einsätze darauf (auch vergangene Tage) werden entfernt; die Fahrzeuge stehen an diesen Tagen dann ohne Baustelle da. Das kann nicht rückgängig gemacht werden.`)) return;
                        void page.run(() => api(`/api/sites/${s.id}`, { method: "DELETE", body: { version: s.version } }), `„${s.name}“ wurde endgültig gelöscht.`);
                      }}
                    >
                      Endgültig löschen
                    </Button>
                  )}
                </>
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <ColorDot color={s.color} />
                <span className="text-lg font-bold">{s.name}</span>
                <Tag tone={STATUS_TONE[s.status as SiteStatus] ?? "slate"}>{SITE_STATUS_LABELS[s.status as SiteStatus] ?? s.status}</Tag>
                {s.adHoc && <Tag>freier Eintrag</Tag>}
                {ended && <Tag tone="red">Zeitraum abgelaufen</Tag>}
                {!s.active && <Tag>inaktiv</Tag>}
                {!s.active && <AutoDeleteTag deactivatedAt={s.deactivatedAt} days={autoDeleteDays} />}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
                {s.address && (
                  <a href={mapsUrl(s.address)} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                    📍 {s.address}
                  </a>
                )}
                {s.manager && <span className="font-semibold text-ink/80">👷 {s.manager.firstName} {s.manager.lastName}</span>}
                {s.customer && <span>Kunde: {s.customer}</span>}
                {s.orderNumber && <span>Projekt-Nr.: {s.orderNumber}</span>}
                {(s.startDate || s.endDate) && (
                  <span>
                    {formatDate(s.startDate)} – {formatDate(s.endDate)}
                  </span>
                )}
              </div>
              {s.note && <div className="mt-0.5 text-sm italic text-muted">{s.note}</div>}
            </Row>
          );
        })}
      </ListBox>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Baustelle anlegen" : "Baustelle bearbeiten"}>
        {editing !== null && (
          <SiteForm
            key={editing === "new" ? "new" : editing.id}
            site={editing === "new" ? null : editing}
            managers={managers}
            onDone={(text) => {
              setEditing(null);
              page.setMsg({ tone: "success", text });
            }}
            onCancel={() => setEditing(null)}
          />
        )}
      </Dialog>
    </div>
  );
}

function SiteForm({ site, managers, onDone, onCancel }: { site: Site | null; managers: Manager[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const form = useSave();
  const [managerId, setManagerId] = useState(site?.managerId ?? "");
  const manager = managers.find((m) => m.id === managerId) ?? (site?.manager?.id === managerId ? site.manager : undefined);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const body = {
          name: str(f, "name"),
          address: str(f, "address") || null,
          customer: str(f, "customer") || null,
          orderNumber: str(f, "orderNumber") || null,
          startDate: str(f, "startDate") || null,
          endDate: str(f, "endDate") || null,
          status: str(f, "status"),
          note: str(f, "note") || null,
          contactName: str(f, "contactName") || null,
          contactPhone: str(f, "contactPhone") || null,
          accessNote: str(f, "accessNote") || null,
          color: manager?.color ?? str(f, "color"),
          managerId: managerId || null,
        };
        const ok = await form.run(
          () => (site ? api(`/api/sites/${site.id}`, { method: "PATCH", body: { ...body, version: site.version } }) : api("/api/sites", { body })),
          "",
        );
        if (ok) onDone(`Baustelle "${body.name}" gespeichert.`);
      }}
    >
      {form.msg?.tone === "error" && <MessageBar msg={form.msg} />}
      <Field label="Name">
        <Input name="name" defaultValue={site?.name} required maxLength={100} autoFocus />
      </Field>
      <Field label="Adresse" hint="Wird für den Navigationslink (Google Maps) verwendet.">
        <Input name="address" defaultValue={site?.address ?? ""} maxLength={200} placeholder="Straße Nr., PLZ Ort" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kunde (optional)">
          <Input name="customer" defaultValue={site?.customer ?? ""} maxLength={100} />
        </Field>
        <Field label="Projekt-Nr. (optional)">
          <Input name="orderNumber" defaultValue={site?.orderNumber ?? ""} maxLength={50} />
        </Field>
      </div>
      <div className="grid grid-cols-2 items-end gap-3">
        <Field label="Zeitraum von">
          <Input name="startDate" type="date" defaultValue={site?.startDate ?? ""} />
        </Field>
        <Field label="bis">
          <Input name="endDate" type="date" defaultValue={site?.endDate ?? ""} />
        </Field>
      </div>
      <Field label="Status">
        <Select name="status" defaultValue={site?.status ?? "PLANNED"}>
          {SITE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {SITE_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="👷 Meister (optional)" hint={managers.length === 0 ? "Noch kein Meister angelegt (Ausbildungsstand „Meister“ unter Mitarbeiter)." : undefined}>
        <Select value={managerId} onChange={(e) => setManagerId(e.target.value)}>
          <option value="">– kein Meister –</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.firstName} {m.lastName}
            </option>
          ))}
          {site?.manager && !managers.some((m) => m.id === site.manager!.id) && (
            <option value={site.manager.id}>
              {site.manager.firstName} {site.manager.lastName} (inaktiv)
            </option>
          )}
        </Select>
      </Field>
      {manager?.color ? (
        <p className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 text-sm">
          <span className="size-6 shrink-0 rounded-full ring-1 ring-line" style={{ backgroundColor: manager.color }} aria-hidden />
          Farbe kommt vom Meister {manager.firstName} {manager.lastName}.
        </p>
      ) : (
        <ColorField name="color" defaultValue={site?.color ?? "#2563eb"} />
      )}
      <Field label="Notiz (optional)">
        <textarea name="note" defaultValue={site?.note ?? ""} maxLength={1000} rows={3} className="block w-full rounded-lg border border-line px-3 py-2 text-base" />
      </Field>
      <fieldset className="space-y-3 rounded-lg border border-line p-3">
        <legend className="px-1 font-semibold">🔧 Infos für die Monteure (optional)</legend>
        <p className="text-sm text-muted">Erscheinen in „Meine Einteilung“ bei allen, die auf der Baustelle eingeteilt sind.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ansprechpartner vor Ort">
            <Input name="contactName" defaultValue={site?.contactName ?? ""} maxLength={100} placeholder="z. B. Herr Wagner (Bauleitung)" />
          </Field>
          <Field label="Telefon">
            <Input name="contactPhone" type="tel" defaultValue={site?.contactPhone ?? ""} maxLength={40} placeholder="0171 1234567" />
          </Field>
        </div>
        <Field label="Zugang, Schlüssel, Parken">
          <textarea
            name="accessNote"
            defaultValue={site?.accessNote ?? ""}
            maxLength={500}
            rows={2}
            placeholder="z. B. Schlüsselbox Code 4711, Parken im Hof, Eingang über Rampe"
            className="block w-full rounded-lg border border-line px-3 py-2 text-base"
          />
        </Field>
        {site ? <SiteFiles siteId={site.id} files={site.files ?? []} /> : <p className="text-sm text-muted">📎 Pläne und Fotos können nach dem ersten Speichern hinzugefügt werden.</p>}
      </fieldset>
      <FormActions busy={form.busy} onCancel={onCancel} />
    </form>
  );
}
