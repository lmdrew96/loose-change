"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { EntryCard, SkeletonCards, type EntryWithAudio } from "@/components/EntryCard";
import { SettingsLink } from "@/components/AppNav";
import { SortFocus } from "@/components/SortFocus";
import { useEntryActions } from "@/components/useEntryActions";
import { DESTINATIONS } from "@/lib/labels";
import { replaceQueryParams } from "@/lib/urlState";

const PAGE_SIZE = 20;

const MODES = [
  { id: "list", label: "List" },
  { id: "focus", label: "One at a time" },
] as const;

/**
 * Where everything you've caught waits to be decided on. Inbox (a list you
 * couldn't act on) and Triage (one card at a time) used to be two tabs over
 * the same entries; now the list has the actions on each card, and the
 * one-at-a-time view is an optional focus mode inside the same screen.
 */
export function SortScreen() {
  const searchParams = useSearchParams();
  const focus = searchParams.get("mode") === "focus";

  return (
    <main className="flex flex-1 flex-col bg-jungle p-6 text-neutral-100">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl">Sort</h1>
        <SettingsLink />
      </header>

      <div className="mb-4 flex gap-2" role="group" aria-label="How to sort">
        {MODES.map((mode) => {
          const active = (mode.id === "focus") === focus;
          return (
            <button
              key={mode.id}
              aria-pressed={active}
              onClick={() => replaceQueryParams({ mode: mode.id === "focus" ? "focus" : null })}
              className={`min-h-11 rounded-full px-4 text-sm ${
                active ? "bg-gold font-medium text-jungle" : "text-beaver hover:text-gold"
              }`}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      {focus ? <SortFocus /> : <SortList />}
    </main>
  );
}

function SortList() {
  const { isAuthenticated } = useConvexAuth();
  // A growing list rather than fixed pages: each Keep / Delete / Send takes a
  // card out of the list, which would shift fixed page boundaries under you.
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.listInbox,
    isAuthenticated ? {} : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  if (status === "LoadingFirstPage") return <SkeletonCards />;

  return (
    <div className="flex-1 space-y-2">
      {results.length === 0 && <p className="text-sm text-beaver">Nothing to sort. Everything you catch lands here.</p>}
      {results.map((entry) => (
        <SortCard key={entry._id} entry={entry} />
      ))}
      {status === "CanLoadMore" && (
        <button onClick={() => loadMore(PAGE_SIZE)} className="min-h-11 w-full text-sm text-gold">
          Show more
        </button>
      )}
      {status === "LoadingMore" && <SkeletonCards count={1} />}
    </div>
  );
}

function SortCard({ entry }: { entry: EntryWithAudio }) {
  const { keep, discard, sendViaClipboard } = useEntryActions();
  const [editing, setEditing] = useState(false);
  const [choosingDestination, setChoosingDestination] = useState(false);

  const actionClass = "inline-flex min-h-11 items-center px-2 text-sm";

  return (
    <div>
      <EntryCard
        entry={entry}
        editing={editing}
        onEditingChange={setEditing}
        actions={
          <>
            <button
              onClick={() => setChoosingDestination((v) => !v)}
              disabled={!entry.transcript}
              aria-expanded={choosingDestination}
              className={`${actionClass} font-medium text-gold disabled:opacity-30`}
            >
              Send…
            </button>
            <button onClick={() => void keep(entry._id, { undoable: true })} className={`${actionClass} font-medium text-gold`}>
              Keep
            </button>
            <button onClick={() => void discard(entry._id)} className={`${actionClass} text-beaver hover:text-neutral-100`}>
              Delete
            </button>
            <button
              onClick={() => setEditing(true)}
              disabled={editing || entry.transcript === null || entry.transcriptionStatus === "pending"}
              aria-label="More: edit text"
              title="Edit text"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-lg text-beaver hover:text-gold disabled:opacity-30"
            >
              ⋯
            </button>
          </>
        }
      />
      {choosingDestination && (
        <div className="mt-1 flex flex-wrap gap-2 rounded-lg border border-olive p-2" role="group" aria-label="Send to">
          {DESTINATIONS.map((d) => (
            <button
              key={d.id}
              onClick={() => void sendViaClipboard(entry, d.id)}
              className="min-h-11 rounded-lg bg-olive px-3 text-sm text-white"
            >
              {d.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
