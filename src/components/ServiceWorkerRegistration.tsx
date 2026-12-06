"use client";

import { useEffect } from "react";

const isLocalhost = (): boolean => ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

/**
 * Registers the offline service worker, except on localhost. In dev the
 * worker's cache-first /_next/static leaked into every other app run on
 * localhost:3000, so there it's never registered, and any copy left from
 * before is unregistered and its caches cleared. (public/sw.js also stands
 * down on localhost, which covers the other apps' tabs this code never runs
 * in.) Offline behaviour is tested on a deployed preview instead.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV !== "production" || isLocalhost()) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.all(registrations.map((r) => r.unregister())))
        .then(() => caches.keys())
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith("loose-change-")).map((k) => caches.delete(k))))
        .catch((err) => console.error("Couldn't clear the dev service worker:", err));
      return;
    }

    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.error("Service worker registration failed:", err);
    });
  }, []);

  return null;
}
