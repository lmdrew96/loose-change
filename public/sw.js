// Bumped whenever the caching strategy changes — activate() drops every other
// cache, which also evicts anything a previous version stored incorrectly.
const CACHE_NAME = "loose-change-shell-v3";
const OFFLINE_URL = "/offline";
const SHELL_URL = "/";

// Only genuinely public routes belong here. A Clerk-protected route would
// follow the sign-in redirect during install (the service worker registers on
// /sign-in too) and get cached as a sign-in page under its own key, for the
// life of this cache. /offline is public via middleware.ts's isPublicRoute; "/"
// depends on who's signed in, so it's cached at runtime instead — see below.
const PRECACHE_URLS = [OFFLINE_URL, "/manifest.webmanifest"];

// On localhost this worker stands down: it caches nothing, intercepts nothing,
// and unregisters itself. localhost:3000 is shared by every app in dev, and
// Turbopack's dev chunk names don't change on edit, so a cache-first
// /_next/static here served other apps (Kindling) stale CSS and JS. A copy
// installed before this fix is replaced by this one the next time Loose
// Change runs on that port, and then removes itself.
const IS_LOCALHOST = ["localhost", "127.0.0.1", "[::1]"].includes(self.location.hostname);

self.addEventListener("install", (event) => {
  if (IS_LOCALHOST) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  if (IS_LOCALHOST) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.filter((key) => key.startsWith("loose-change-")).map((key) => caches.delete(key))))
        .then(() => self.registration.unregister()),
    );
    return;
  }
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// A response is only worth storing if it's the real thing. `redirected` catches
// the Clerk sign-in bounce, which is a 200 by the time it reaches us.
const isCacheable = (response) => response && response.ok && !response.redirected;

// Content-hashed build assets — immutable, so cache-first is always correct.
// Caching these is what makes an offline cold start actually hydrate rather
// than serving cached HTML that can't boot.
async function handleStaticAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE_NAME);
    void cache.put(request, response.clone());
  }
  return response;
}

// Record is the one screen that must survive no signal: capture writes to
// IndexedDB first and syncs later, so the app is genuinely useful offline —
// but only if its shell is on the device. Network-first keeps it fresh when
// online, and the cached copy is what a cold offline start falls back to.
//
// Signed out, "/" is the public landing page instead (middleware.ts marks it with
// this header). Caching that would replace Record for the next offline start.
const LANDING_HEADER = "x-loose-change-landing";

async function handleShellNavigation(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response) && !response.headers.has(LANDING_HEADER)) {
      const cache = await caches.open(CACHE_NAME);
      void cache.put(SHELL_URL, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(SHELL_URL)) ?? (await caches.match(OFFLINE_URL)) ?? Response.error();
  }
}

// Every other route needs the network for its data anyway, so there's nothing
// useful to show from cache — the offline page explains that.
async function handleOtherNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match(OFFLINE_URL)) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  if (IS_LOCALHOST) return;
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(handleStaticAsset(request));
    return;
  }

  if (request.mode !== "navigate") return;

  event.respondWith(
    url.pathname === SHELL_URL ? handleShellNavigation(request) : handleOtherNavigation(request),
  );
});

// Reminder pushes carry { title, body, url } — see convex/push.ts. Older
// ones carried { entryId } for a kept entry instead.
self.addEventListener("push", (event) => {
  if (!event.data) return;
  const { title, body, url, entryId } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      data: { url, entryId },
    }),
  );
});

// A reminder opens Sort, where the waiting captures are. A notification
// delivered before that change still opens the kept entry it named.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url, entryId } = event.notification.data ?? {};
  const target = url ?? (entryId ? `/kept?entry=${encodeURIComponent(entryId)}` : "/sort");
  event.waitUntil(self.clients.openWindow(target));
});
