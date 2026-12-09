"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { EntryCard, SkeletonCards } from "@/components/EntryCard";
import { KeptSearch } from "@/components/KeptSearch";
import { SettingsLink } from "@/components/AppNav";
import { useEntryActions } from "@/components/useEntryActions";
import { STATUS_LABELS } from "@/lib/labels";
import { replaceQueryParams } from "@/lib/urlState";

const PAGE_SIZE = 20;

// Promoted and discarded entries used to have no browse surface at all — you
// could only reach them by guessing a search term. Kept stays the default
// since it's the archive you actually revisit.
const TABS = [
  { status: "kept", label: STATUS_LABELS.kept, empty: "No keepers yet. The good ones from Sort end up here." },
  { status: "promoted", label: STATUS_LABELS.promoted, empty: "Nothing’s left the jar yet. Send something from Sort." },
  { status: "discarded", label: STATUS_LABELS.discarded, empty: "Nothing tossed. Deleted captures wait here for 30 days." },
] as const;

type Status = (typeof TABS)[number]["status"];

const asStatus = (value: string | null): Status => TABS.find((t) => t.status === value)?.status ?? "kept";

// The page position, remembered for this tab (browser session) so coming
// back from another screen returns to the same page. Cursors are opaque and
// long, so they stay out of the URL; the tab alone lives there.
const PAGE_KEY = "loose-change:archive-page";

function loadCursorStack(status: Status): (string | null)[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PAGE_KEY) ?? "null") as {
      status: Status;
      stack: (string | null)[];
    } | null;
    if (saved?.status === status && Array.isArray(saved.stack) && saved.stack.length > 0) return saved.stack;
  } catch {
    // Unreadable or blocked storage just means starting on page one.
  }
  return [null];
}

/**
 * Where things end up: kept, sent on, or deleted, plus search across all of
 * it. Search used to be its own tab; it lives here now because "find that
 * thing I caught" is the same job as browsing what you kept.
 */
export function KeptScreen() {
  const searchParams = useSearchParams();
  const submittedQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(submittedQuery);

  return (
    <main className="flex flex-1 flex-col bg-page p-6 text-ink">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl">Kept</h1>
        <SettingsLink />
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          replaceQueryParams({ q: query.trim() });
        }}
        role="search"
        className="mb-4 flex gap-2"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search everything you've caught…"
          aria-label="Search transcripts"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-surface-raised bg-transparent px-3 text-base text-ink outline-none placeholder:text-muted focus:border-patina"
        />
        <button type="submit" className="min-h-11 rounded-lg bg-copper px-4 text-sm font-medium text-on-copper">
          Search
        </button>
        {submittedQuery && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              replaceQueryParams({ q: null, status: null });
            }}
            className="min-h-11 rounded-lg px-3 text-sm text-muted hover:text-copper-bright"
          >
            Clear
          </button>
        )}
      </form>

      {submittedQuery ? <KeptSearch query={submittedQuery} /> : <KeptBrowse />}
    </main>
  );
}

function KeptBrowse() {
  const { isAuthenticated } = useConvexAuth();
  const searchParams = useSearchParams();
  const status = asStatus(searchParams.get("tab"));

  // The weekly reminder deep-links to one specific entry. It may sit well past
  // the first page of the archive, so it's fetched directly and pinned above
  // the list rather than hunted for in it.
  const highlightedId = searchParams.get("entry") as Id<"entries"> | null;
  const highlighted = useQuery(
    api.entries.getEntry,
    isAuthenticated && highlightedId ? { entryId: highlightedId } : "skip",
  );
  const [cursorStack, setCursorStack] = useState<(string | null)[]>(() => loadCursorStack(status));

  useEffect(() => {
    try {
      sessionStorage.setItem(PAGE_KEY, JSON.stringify({ status, stack: cursorStack }));
    } catch {
      // Non-fatal: the page just won't be remembered.
    }
  }, [status, cursorStack]);
  const cursor = cursorStack[cursorStack.length - 1];

  const result = useQuery(
    api.entries.listByStatus,
    isAuthenticated ? { status, paginationOpts: { numItems: PAGE_SIZE, cursor } } : "skip",
  );

  const { discard, restore, returnToInbox } = useEntryActions();

  function selectStatus(next: Status) {
    replaceQueryParams({ tab: next === "kept" ? null : next });
    setCursorStack([null]);
  }

  function goNext() {
    if (!result || result.isDone) return;
    setCursorStack((stack) => [...stack, result.continueCursor]);
  }

  function goPrev() {
    setCursorStack((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack));
  }

  const activeTab = TABS.find((t) => t.status === status)!;

  return (
    <>
      <div className="mb-4 flex gap-2" role="tablist" aria-label="Filter by status">
        {TABS.map((tab) => (
          <button
            key={tab.status}
            role="tab"
            aria-selected={tab.status === status}
            onClick={() => selectStatus(tab.status)}
            className={`min-h-11 rounded-full px-4 text-sm ${
              tab.status === status ? "border border-patina bg-surface-raised font-bold text-ink" : "border border-transparent text-muted hover:text-copper-bright"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {highlighted && (
        <div className="mb-4">
          <p className="mb-2 text-xs text-muted">From your reminder</p>
          <EntryCard entry={highlighted} initiallyExpanded showStatus />
        </div>
      )}

      <div className="flex-1 space-y-2">
        {result === undefined && <SkeletonCards />}
        {result?.page.length === 0 && <p className="text-muted">{activeTab.empty}</p>}
        {result?.page
          .filter((entry) => entry._id !== highlightedId)
          .map((entry) => (
          <EntryCard
            key={entry._id}
            entry={entry}
            actions={
              status === "discarded" ? (
                <button
                  onClick={() => void restore(entry._id)}
                  className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-copper-bright underline"
                >
                  Restore
                </button>
              ) : (
                <>
                  <button
                    onClick={() => void returnToInbox(entry._id)}
                    className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-copper-bright underline"
                  >
                    Back to Sort
                  </button>
                  {/* The same 30-day soft delete as everywhere else, in the same
                      calm style: the undo is the safety net, not a red button. */}
                  <button onClick={() => void discard(entry._id)} className="inline-flex min-h-11 items-center px-2 text-sm text-muted hover:text-ink">
                    Delete
                  </button>
                </>
              )
            }
          />
        ))}
      </div>

      <div className="mt-4 flex justify-between">
        <button onClick={goPrev} disabled={!result || cursorStack.length <= 1} className="min-h-11 px-2 text-sm text-copper-bright disabled:opacity-30">
          ← Previous
        </button>
        <button onClick={goNext} disabled={!result || result.isDone} className="min-h-11 px-2 text-sm text-copper-bright disabled:opacity-30">
          Next →
        </button>
      </div>
    </>
  );
}
