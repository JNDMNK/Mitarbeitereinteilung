"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api-client";
import { PUSH_TYPE_INFO, type PushType } from "@/lib/push-types";

type Device = { id: string; endpoint: string; device: string | null; createdAt: string; lastOkAt: string | null };

const noop = () => () => {};

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function withTimeout<T>(p: Promise<T>, ms: number, error: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(error)), ms))]);
}

/** Service Worker sicher aktiv (abonnieren klappt nur mit aktivem Worker – z. B. direkt nach dem ersten Öffnen noch nicht) */
async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return withTimeout(navigator.serviceWorker.ready, 15_000, "Die App ist auf diesem Gerät noch nicht fertig eingerichtet. Bitte Seite neu laden und nochmal versuchen.");
}

const isAndroid = () => /android/i.test(navigator.userAgent);

/** Fehlermeldungen der Browser in verständliche Hinweise übersetzen */
function explain(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  const text = err instanceof Error ? err.message : String(err);
  const detail = name && name !== "Error" ? ` (${name}: ${text})` : "";
  if (err instanceof ApiClientError) return text;
  if (name === "NotAllowedError")
    return isAndroid()
      ? "Benachrichtigungen sind blockiert. Bitte im Browser (⋮ → Einstellungen → Website-Einstellungen → Benachrichtigungen) und in den Android-Einstellungen (Apps → Chrome bzw. die App → Benachrichtigungen) erlauben, dann Seite neu laden."
      : `Benachrichtigungen sind im Browser blockiert.${detail}`;
  if (name === "AbortError" || /push service|registration failed|gcm|fcm/i.test(text))
    return (
      "Der Push-Dienst des Handys ist nicht erreichbar. Mögliche Gründe: Handy ohne Google-Dienste (z. B. neuere Huawei), " +
      "Brave-Browser (dort unter Einstellungen → Datenschutz „Google-Dienste für Push-Nachrichten verwenden“ einschalten), " +
      "Werbeblocker/Pi-hole im WLAN, Energiesparmodus. Tipp: in Chrome öffnen oder kurz über mobile Daten statt WLAN probieren." +
      detail
    );
  if (name === "InvalidStateError") return `Die App war noch nicht fertig geladen. Bitte Seite neu laden und nochmal versuchen.${detail}`;
  return text + detail;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
}

/** Push-Benachrichtigungen für dieses Gerät an/aus, Arten wählen, Geräte verwalten */
export function PushPanel({ enabled, types, muted: initialMuted, devices }: { enabled: boolean; types: PushType[]; muted: PushType[]; devices: Device[] }) {
  const router = useRouter();
  const supported = useSyncExternalStore(noop, () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, () => true);
  const secure = useSyncExternalStore(noop, () => window.isSecureContext, () => true);
  const android = useSyncExternalStore(noop, () => /android/i.test(navigator.userAgent), () => false);
  const ios = useSyncExternalStore(noop, () => /iphone|ipad|ipod/i.test(navigator.userAgent), () => false);
  const standalone = useSyncExternalStore(
    noop,
    () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => false,
  );
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [muted, setMuted] = useState<PushType[]>(initialMuted);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!supported) return;
    let alive = true;
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (!alive) return;
      setPermission(Notification.permission);
      // abonniert, aber Server kennt das Gerät nicht mehr (z. B. entfernt) -> als aus anzeigen
      setEndpoint(sub && devices.some((d) => d.endpoint === sub.endpoint) ? sub.endpoint : null);
    })().catch(() => alive && setEndpoint(null));
    return () => {
      alive = false;
    };
  }, [supported, devices]);

  // nach Rückkehr aus den Einstellungen (Benachrichtigungen erlaubt?) neu prüfen
  useEffect(() => {
    if (!supported) return;
    const check = () => document.visibilityState === "visible" && setPermission(Notification.permission);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [supported]);

  async function activate() {
    setBusy(true);
    setMsg(null);
    try {
      const perm = await withTimeout(Notification.requestPermission(), 60_000, "Keine Antwort auf die Nachfrage „Benachrichtigungen erlauben?“. Bitte nochmal versuchen.");
      setPermission(perm);
      if (perm !== "granted") throw new DOMException("permission " + perm, "NotAllowedError");
      const { publicKey } = await api<{ publicKey: string }>("/api/push/key");
      const reg = await registration();
      let sub = await reg.pushManager.getSubscription();
      // anderer Schlüssel (z. B. nach Neuinstallation) -> neu abonnieren
      if (sub) await sub.unsubscribe();
      sub = await withTimeout(
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }),
        25_000,
        "Der Push-Dienst des Handys antwortet nicht (z. B. Werbeblocker/Pi-hole im WLAN, Handy ohne Google-Dienste). Tipp: kurz über mobile Daten statt WLAN probieren.",
      );
      await api("/api/push/subscribe", { method: "POST", body: sub.toJSON() });
      setEndpoint(sub.endpoint);
      setMsg({ ok: true, text: "Benachrichtigungen auf diesem Gerät aktiviert." });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: explain(err) || "Aktivieren fehlgeschlagen." });
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    setBusy(true);
    setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api("/api/push/subscribe", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      }
      setEndpoint(null);
      setMsg({ ok: true, text: "Benachrichtigungen auf diesem Gerät ausgeschaltet." });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ delivered: number }>("/api/push/test", { method: "POST" });
      setMsg({ ok: true, text: `Test an ${r.delivered} Gerät(e) geschickt.` });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function toggle(t: PushType, on: boolean) {
    const next = on ? muted.filter((x) => x !== t) : [...muted, t];
    setMuted(next);
    try {
      await api("/api/push/prefs", { method: "PATCH", body: { muted: next } });
    } catch {
      setMuted(muted);
    }
  }

  async function removeDevice(id: string) {
    await api(`/api/push/devices/${id}`, { method: "DELETE" }).catch(() => {});
    router.refresh();
  }

  if (!enabled) return <p className="text-muted">Push-Benachrichtigungen sind vom Admin ausgeschaltet.</p>;

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-slate-50 p-3 ring-1 ring-line">
        {!supported ? (
          ios && !standalone ? (
            <p>
              📱 <strong>iPhone/iPad:</strong> Benachrichtigungen gehen nur in der installierten App. Erst über <strong>Teilen → „Zum Home-Bildschirm“</strong> installieren, die App vom Home-Bildschirm öffnen und dann hier aktivieren.
            </p>
          ) : !secure ? (
            <p>
              🔒 Push geht nur über die <strong>https-Adresse</strong> der App (nicht über <code>http://</code> oder die IP-Adresse im WLAN). Bitte die App über die
              https-Adresse öffnen bzw. neu installieren.
            </p>
          ) : android ? (
            <p>
              Dieser Browser unterstützt keine Push-Benachrichtigungen. Häufige Ursache: Der Link wurde <strong>in WhatsApp, Outlook o. Ä. geöffnet</strong>. Bitte die
              Adresse in <strong>Chrome</strong> öffnen (⋮ → „In Chrome öffnen“) oder die App über ⋮ → „Zum Startbildschirm hinzufügen“ installieren.
            </p>
          ) : (
            <p>Dieser Browser unterstützt keine Push-Benachrichtigungen.</p>
          )
        ) : endpoint === undefined ? (
          <p className="text-muted">Prüfe dieses Gerät …</p>
        ) : endpoint ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto font-semibold text-green-800">✓ Aktiv auf diesem Gerät</span>
            <Button variant="secondary" onClick={test} disabled={busy}>
              Test senden
            </Button>
            <Button variant="secondary" onClick={deactivate} disabled={busy}>
              Ausschalten
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {permission === "denied" ? (
              android ? (
                <div className="space-y-1 text-red-800">
                  <p className="font-semibold">Benachrichtigungen sind auf diesem Handy für die App blockiert. So erlauben:</p>
                  <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                    <li>
                      <strong>Im Browser:</strong> oben links neben der Adresse auf das Symbol (🔒 bzw. ⚙︎) tippen → <strong>Berechtigungen</strong> →{" "}
                      <strong>Benachrichtigungen</strong> → erlauben. (Installierte App: lange auf das App-Symbol drücken → ⓘ App-Info → Benachrichtigungen.)
                    </li>
                    <li>
                      <strong>In Android:</strong> Einstellungen → Apps → <strong>Chrome</strong> (bzw. der verwendete Browser) → Benachrichtigungen → einschalten.
                    </li>
                    <li>Zurück in die App und nochmal auf „Aktivieren“ tippen.</li>
                  </ol>
                </div>
              ) : (
                <p className="text-red-800">
                  Benachrichtigungen sind für diese Seite im Browser blockiert. Bitte in den Browser-Einstellungen für diese Seite erlauben (Schloss-Symbol neben der Adresse) und nochmal versuchen.
                </p>
              )
            ) : (
              <p>Auf diesem Gerät sind Benachrichtigungen noch aus.</p>
            )}
            <Button onClick={activate} disabled={busy}>
              🔔 {permission === "denied" ? "Nochmal versuchen" : "Auf diesem Gerät aktivieren"}
            </Button>
          </div>
        )}
        {msg && <p className={`mt-2 text-sm font-semibold ${msg.ok ? "text-green-800" : "text-red-800"}`}>{msg.text}</p>}
      </div>

      {types.length > 0 && (
        <fieldset>
          <legend className="mb-1 font-semibold">Ich möchte benachrichtigt werden bei:</legend>
          {types.map((t) => (
            <label key={t} className="flex min-h-11 cursor-pointer items-start gap-3 py-1">
              <input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-brand-600" checked={!muted.includes(t)} onChange={(e) => toggle(t, e.target.checked)} />
              <span>
                <span className="font-semibold">
                  {PUSH_TYPE_INFO[t].icon} {PUSH_TYPE_INFO[t].label}
                </span>
                <span className="block text-sm text-muted">{PUSH_TYPE_INFO[t].description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {devices.length > 0 && (
        <div>
          <p className="mb-1 font-semibold">Angemeldete Geräte</p>
          <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{d.device ?? "Gerät"}</span>
                  <span className="block text-xs text-muted">
                    seit {fmt(d.createdAt)}
                    {d.lastOkAt ? ` · zuletzt zugestellt ${fmt(d.lastOkAt)}` : ""}
                  </span>
                </span>
                <button type="button" onClick={() => removeDevice(d.id)} className="min-h-10 rounded-lg px-3 font-semibold text-red-800 hover:bg-red-50">
                  Entfernen
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
