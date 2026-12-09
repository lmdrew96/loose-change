"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConvexAuth, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { EntryCard, SkeletonCards, type EntryWithAudio } from "@/components/EntryCard";
import { SettingsLink } from "@/components/AppNav";
import { SortFocus } from "@/components/SortFocus";
import { SendSheet } from "@/components/SendSheet";
import { useEntryActions } from "@/components/useEntryActions";
import { replaceQueryParams } from "@/lib/urlState";
import { formatCount } from "@/lib/format";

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
  const { isAuthenticated } = useConvexAuth();
  const untriaged = useQuery(api.entries.getUntriagedCount, isAuthenticated ? {} : "skip");

  return (
    <main className="flex flex-1 flex-col bg-page p-6 text-ink">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl">Sort</h1>
          {/* The coin counter: Atari numerals, the only place outside the tab
              badge that font appears. */}
          {untriaged && untriaged.count > 0 && (
            <p className="mt-0.5 text-sm text-muted">
              <span className="font-coin text-xs text-copper-bright">{formatCount(untriaged)}</span> in the jar
            </p>
          )}
        </div>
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
                active ? "border border-patina bg-surface-raised font-bold text-ink" : "border border-transparent text-muted hover:text-copper-bright"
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

  if (status === "LoadingFirstPage") return <SkeletonCards lid />;

  return (
    <div className="flex-1 space-y-2">
      {results.length === 0 && (
        <p className="text-muted">Jar&rsquo;s empty. Go catch something.</p>
      )}
      {results.map((entry) => (
        <SortCard key={entry._id} entry={entry} />
      ))}
      {status === "CanLoadMore" && (
        <button onClick={() => loadMore(PAGE_SIZE)} className="min-h-11 w-full text-sm text-copper-bright">
          Show more
        </button>
      )}
      {status === "LoadingMore" && <SkeletonCards count={1} lid />}
    </div>
  );
}

function SortCard({ entry }: { entry: EntryWithAudio }) {
  const { keep, discard } = useEntryActions();
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);

  // One loud button per card: Send… in copper. Keep is a patina outline and
  // Delete stays quiet, since the undo toast is the safety net.
  const actionClass = "inline-flex min-h-11 items-center rounded-lg px-3 text-sm";

  return (
    <div>
      <EntryCard
        entry={entry}
        editing={editing}
        onEditingChange={setEditing}
        editDetails
        lid
        actions={
          <>
            <button
              onClick={() => setSending(true)}
              disabled={!entry.transcript}
              aria-haspopup="dialog"
              className={`${actionClass} bg-copper font-bold text-on-copper hover:bg-copper-bright disabled:opacity-30`}
            >
              Send…
            </button>
            <button onClick={() => void keep(entry._id, { undoable: true })} className={`${actionClass} border border-patina font-bold text-patina`}>
              Keep
            </button>
            <button onClick={() => void discard(entry._id)} className={`${actionClass} text-muted hover:text-ink`}>
              Delete
            </button>
            <button
              onClick={() => setEditing(true)}
              disabled={editing || entry.transcript === null || entry.transcriptionStatus === "pending"}
              aria-label="More: edit text and details"
              title="Edit"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-lg text-muted hover:text-copper-bright disabled:opacity-30"
            >
              ⋯
            </button>
          </>
        }
      />
      {sending && <SendSheet entry={entry} onClose={() => setSending(false)} />}
    </div>
  );
}
