/* Service Worker der Mitarbeitereinteilung.
 * Bewusst zurückhaltend: Seiten und API-Daten kommen immer aus dem Netz.
 * Einzige Ausnahme: „Meine Einteilung“ wird nach jedem erfolgreichen Laden
 * gespeichert und ist ohne Netz mit Hinweis „Stand: …“ weiter lesbar.
 * Gecacht werden sonst nur unveränderliche Build-Dateien (/_next/static) und
 * Icons; ohne Netz erscheint eine Offline-Seite. Außerdem: Push-Benachrichtigungen. */
const VERSION = "v3";
const STATIC_CACHE = `einteilung-static-${VERSION}`;
/* nicht versioniert: soll ein App-Update überstehen; wird beim Abmelden gelöscht */
const MINE_CACHE = "einteilung-mine";
const MINE_URL = "/meine-einteilung";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll([OFFLINE_URL, "/icons/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE && k !== MINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Seitenaufrufe: immer Netz, ohne Netz die gespeicherte „Meine Einteilung“ bzw. die Offline-Seite
  if (req.mode === "navigate") {
    const mine = url.pathname === MINE_URL;
    event.respondWith(
      fetch(req)
        .then((res) => {
          // nur echte, erfolgreiche Antworten speichern (keine Umleitung zur Anmeldung)
          if (mine && res.ok && !res.redirected && res.type === "basic") {
            const copy = res.clone();
            event.waitUntil(caches.open(MINE_CACHE).then((c) => c.put(MINE_URL, copy)));
          }
          return res;
        })
        .catch(async () => {
          if (mine || url.pathname === "/") {
            const hit = await caches.open(MINE_CACHE).then((c) => c.match(MINE_URL, { ignoreVary: true, ignoreSearch: true }));
            if (hit) return markOffline(hit);
          }
          return caches.match(OFFLINE_URL);
        }),
    );
    return;
  }

  // Unveränderliche Build-Dateien und Icons: Cache zuerst
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
  }
  // alles andere (API, Daten): normal über das Netz
});

/** gespeicherte Seite: Offline-Hinweis per Stil einblenden (kein Skript nötig, CSP erlaubt Inline-Stile) */
async function markOffline(res) {
  const html = await res.text();
  const style = "<style>[data-offline-banner]{display:block!important}</style>";
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  return new Response(html.replace("</head>", `${style}</head>`), { status: 200, headers });
}

// Push-Benachrichtigung anzeigen
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Mitarbeitereinteilung";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      lang: "de",
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/" },
    }),
  );
});

// Antippen: vorhandenes Fenster der App nutzen, sonst neues öffnen
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
      for (const client of list) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          await client.focus();
          if ("navigate" in client) return client.navigate(target).catch(() => undefined);
          return undefined;
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
