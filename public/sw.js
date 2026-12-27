/* PUMMA service worker: notifications only.
 *
 * Deliberately not a caching worker. Offline support would mean deciding what
 * a stale task list is worth, and this file exists for one job: receive a
 * push, show it, and put the person in front of the thing it was about.
 *
 * No secrets live here. It is a public file by nature; everything it does is
 * either display or a same-origin fetch carrying the user's own cookie.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

/* A fetch handler that leaves every request alone but one.
 *
 * Chromium will not treat a site as installable unless its service worker
 * handles `fetch`: no handler, no `beforeinstallprompt`, and PUMMA never
 * reaches a home screen. With no respondWith the request falls through to the
 * network exactly as it would have. Real caching here would mean deciding what
 * a stale task list is worth.
 *
 * The one is what Android's share menu hands over (/share/take). With no
 * connection the browser would drop it and show its own error, so it is shown
 * on a page that waits for the connection instead.
 */
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "POST") return;
  if (new URL(request.url).pathname !== "/share/take") return;
  const copy = request.clone();
  event.respondWith(fetch(request).catch(() => waitingPage(copy)));
});

/** What was shared, kept on screen until there is a connection to save it with. */
async function waitingPage(request) {
  const form = await request.formData();
  const parts = ["title", "text", "url"]
    .map((name) => String(form.get(name) || "").trim())
    .filter((part, i, all) => part && all.indexOf(part) === i);
  const text = parts.join("\n");
  const safe = text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not saved yet</title>
<style>body{font:15px/1.5 system-ui;margin:0;padding:15vh 24px;background:#eef2f6;color:#1b1f24}
main{max-width:340px;margin:auto}h1{font-size:18px;margin:0 0 8px}p{margin:0 0 14px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,monospace;background:#fff;border-radius:10px;padding:12px;margin:0 0 14px}
a{display:block;text-align:center;padding:12px;border-radius:10px;background:#3170c8;color:#fff;font-weight:700;text-decoration:none}</style>
<main><h1>No connection</h1><p>This is not saved yet. Keep this page open, and try again when you are back online.</p>
<pre>${safe}</pre><a href="/share#${encodeURIComponent(text)}">Try again</a></main></html>`;
  return new Response(page, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  const title = data.title || "PUMMA";
  const actions = [];
  // Join first: it is the only reason somebody taps a meeting reminder in a
  // hurry. iOS renders no actions at all, which is why the notification body
  // still opens the app to a sheet carrying the same button.
  if (data.joinUrl) actions.push({ action: "join", title: "Join" });
  if (data.kind === "task") actions.push({ action: "done", title: "Done" });
  actions.push({ action: "snooze", title: "Snooze 10m" });

  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      // The notification's own id, so a re-send replaces the banner rather
      // than stacking a second copy of the same reminder.
      tag: data.id || "pumma",
      renotify: false,
      /* Meetings vibrate, tasks do not. A meeting has a room or a call
         waiting; a task is a deadline you can answer in your own time, and
         buzzing for both trains somebody to ignore the buzz. */
      silent: data.kind === "task",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: {
        id: data.id || "",
        url: data.url || "/",
        joinUrl: data.joinUrl || "",
      },
      actions,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const d = event.notification.data || {};
  event.notification.close();

  if (event.action === "join" && d.joinUrl) {
    // Straight to the call. Routing this through the app would put a page
    // load between somebody and a meeting they are already late for.
    event.waitUntil(self.clients.openWindow(d.joinUrl));
    return;
  }

  if (event.action === "snooze" || event.action === "done") {
    const path =
      event.action === "snooze"
        ? `/api/notifications/${encodeURIComponent(d.id)}/snooze`
        : `/api/notifications/${encodeURIComponent(d.id)}/done`;
    // Same-origin, so the session cookie rides along and the route can check
    // the notification actually belongs to whoever is signed in here.
    event.waitUntil(
      fetch(path, { method: "POST", credentials: "include" })
        .then((res) =>
          // A Done turned down (somebody else's Jira ticket) says why, instead of vanishing.
          res.status === 409
            ? res.json().then((body) =>
                self.registration.showNotification("Not marked done", {
                  body: body && body.error ? String(body.error) : "",
                  tag: `refused-${d.id}`,
                }),
              )
            : undefined,
        )
        .catch(() => {}),
    );
    return;
  }

  // The plain click. Focus a tab that already exists and tell it WHICH
  // notification this was, so it opens that notification's own sheet rather
  // than dumping somebody on a page and leaving them to find the thing.
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const mine = all.find((c) => new URL(c.url).origin === self.location.origin);
      if (mine) {
        await mine.focus();
        mine.postMessage({ type: "pumma-notification", id: d.id });
        return;
      }
      // Nothing open — the browser may have been closed entirely. The id goes
      // in the URL so the app can open the same sheet on a cold start.
      const url = d.id
        ? `/?n=${encodeURIComponent(d.id)}`
        : d.url || "/";
      await self.clients.openWindow(url);
    })(),
  );
});

/* A push service can rotate an endpoint on its own. Without this the device
   silently stops receiving anything and nobody finds out until they wonder
   why a meeting went unannounced. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const sub = await self.registration.pushManager.subscribe(
          event.oldSubscription?.options ?? { userVisibleOnly: true },
        );
        await fetch("/api/notifications/subscribe", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
      } catch {
        /* nothing useful to do here; the app re-subscribes on next open */
      }
    })(),
  );
});
