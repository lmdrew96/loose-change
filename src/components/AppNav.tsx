"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { MicIcon, LayersIcon, ArchiveIcon, SettingsIcon } from "@/components/icons";
import { formatCount } from "@/lib/format";

// The app's two jobs plus where things end up: catch a thought, sort the
// pile, find what you kept. Inbox and Triage used to be separate tabs that
// showed the same entries two ways, which is what made the app feel lost.
const TABS = [
  { href: "/", label: "Catch", Icon: MicIcon },
  { href: "/sort", label: "Sort", Icon: LayersIcon },
  { href: "/kept", label: "Kept", Icon: ArchiveIcon },
] as const;

// Settings isn't a tab, but it still gets the bar so there's a way back.
const NAV_PATHS = new Set<string>([...TABS.map((t) => t.href), "/settings"]);

export const hasNavBar = (pathname: string): boolean => NAV_PATHS.has(pathname);

/**
 * The bar the layout renders. "/" is skipped because the server decides there
 * whether it's Record or the signed-out landing page, so Record renders its
 * own bar (which also keeps it there offline, when auth state may never load).
 */
export function LayoutAppNav() {
  const pathname = usePathname();
  if (pathname === "/" || !hasNavBar(pathname)) return null;
  return <AppNav />;
}

/** The same labeled bar, in the same place and order, on every app screen. */
export function AppNav() {
  const pathname = usePathname();
  const { isAuthenticated } = useConvexAuth();
  const untriagedCount = useQuery(api.entries.getUntriagedCount, isAuthenticated ? {} : "skip");
  const sortCount = untriagedCount && untriagedCount.count > 0 ? formatCount(untriagedCount) : null;

  return (
    <>
      {/* Reserves the bar's height at the end of the page, so the last card
          and focus mode's action grid never sit underneath it. */}
      <div aria-hidden className="h-[calc(3.5rem+env(safe-area-inset-bottom))] shrink-0" />
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-surface-raised bg-page pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto flex max-w-lg">
          {TABS.map(({ href, label, Icon }) => {
            const current = pathname === href;
            return (
              <li key={href} className="flex-1">
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  // The current screen is marked by the bar above it and a
                  // bolder label as well as colour.
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 border-t-2 ${
                    current
                      ? "border-copper font-semibold text-copper-bright"
                      : "border-transparent text-muted hover:text-ink"
                  }`}
                >
                  <span className="relative">
                    <Icon size={20} />
                    {/* A copper coin, not a red alert badge: it counts what's
                        in the jar, it doesn't nag. Hidden from screen readers,
                        which hear the count in the label instead. */}
                    {href === "/sort" && sortCount && (
                      <span
                        aria-hidden
                        className="font-coin absolute -top-1.5 left-3.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-copper px-1 text-[10px] leading-none text-on-copper shadow-[inset_0_0_0_1.5px_var(--lc-copper-bright)]"
                      >
                        {sortCount}
                      </span>
                    )}
                  </span>
                  <span className="text-xs leading-none">
                    {label}
                    {href === "/sort" && sortCount && <span className="sr-only"> ({sortCount} waiting)</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

/** Settings lives in each screen's header now, with its name next to the icon. */
export function SettingsLink() {
  return (
    <Link
      href="/settings"
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-muted hover:text-copper-bright"
    >
      <SettingsIcon size={18} />
      Settings
    </Link>
  );
}
