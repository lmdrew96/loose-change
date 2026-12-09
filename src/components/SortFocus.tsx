"use client";

import { useEffect, useRef, useState } from "react";
import { useConvexAuth, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { MicIcon, KeyboardIcon, ChatBubbleIcon } from "@/components/icons";
import { AudioPlayer } from "@/components/AudioPlayer";
import { TranscriptActions, TranscriptEditor, isEdited } from "@/components/TranscriptEditor";
import { SkeletonCards, transcriptPlaceholder } from "@/components/EntryCard";
import { useEntryActions } from "@/components/useEntryActions";
import { SendSheet } from "@/components/SendSheet";
import { formatCount } from "@/lib/format";

/**
 * Sort's focus mode: the old Triage, one card at a time with swipe and the
 * K/D/S shortcuts. Rendered inside SortScreen, which owns the header and the
 * switch back to the list.
 */
export function SortFocus() {
  const { isAuthenticated } = useConvexAuth();
  const { results, status, loadMore } = usePaginatedQuery(
    api.entries.listInbox,
    isAuthenticated ? {} : "skip",
    { initialNumItems: 1 },
  );

  // Position is tracked explicitly rather than always reading results[0],
  // because Skip has to advance without mutating anything. Triaging an entry
  // still removes it from the query reactively, which shifts the next entry
  // into the current index on its own — so cursor only ever moves on Skip.
  const [cursor, setCursor] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const entry = results[cursor];
  const untriagedCount = useQuery(api.entries.getUntriagedCount, isAuthenticated ? {} : "skip");
  // Makes the batch feel finite. Skipped entries are still untriaged, so
  // they're taken off — "left" means left to look at this session. A capped
  // count can't be meaningfully reduced, so it's shown as-is ("500+ left").
  const leftLabel =
    untriagedCount === undefined
      ? null
      : untriagedCount.capped
        ? formatCount(untriagedCount)
        : untriagedCount.count - skipped > 0
          ? String(untriagedCount.count - skipped)
          : null;

  // Covers both "skipped past the end of what's loaded" and the case where a
  // page reactively shrinks out from under us (the entry we just kept no
  // longer matches the query, but more untriaged entries exist further down
  // the index — Convex reports CanLoadMore with a short page rather than
  // auto-advancing). One trigger for both, so they can't fight.
  useEffect(() => {
    if (cursor >= results.length && status === "CanLoadMore") loadMore(1);
  }, [cursor, results.length, status, loadMore]);

  const loading =
    status === "LoadingFirstPage" ||
    status === "LoadingMore" ||
    (cursor >= results.length && status === "CanLoadMore");

  const { keep, discard } = useEntryActions();
  const [sendOpen, setSendOpen] = useState(false);

  // Deliberately does not mutate: a skipped entry stays untriaged and comes
  // back next session. Being able to say "not now" is the whole point — one
  // undecidable entry used to block everything behind it.
  function handleSkip() {
    if (!entry) return;
    setCursor((c) => c + 1);
    setSkipped((n) => n + 1);
  }

  // Keep and Delete get an Undo. Send has none: it writes into another app,
  // which an undo here couldn't take back.
  async function handleKeep() {
    if (!entry) return;
    await keep(entry._id, { undoable: true });
  }

  async function handleDiscard() {
    if (!entry) return;
    await discard(entry._id);
  }


  // Batch-triage speedup for desktop sessions (README frames sorting as a
  // batch/later activity). Ignored while typing — the transcript editor
  // lives on this screen, and a "k" in a correction mustn't keep the entry.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // The send sheet has its own buttons; a "k" there mustn't keep the card.
      if (sendOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("textarea, input, [contenteditable]")) return;
      if (e.key === "k" || e.key === "K") void handleKeep();
      else if (e.key === "d" || e.key === "D") void handleDiscard();
      else if (e.key === "s" || e.key === "S") handleSkip();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className="flex flex-1 flex-col">
      {leftLabel && <p className="mb-2 text-right text-sm text-muted">{leftLabel} left</p>}

      <div className="flex min-h-0 flex-1 items-center justify-center">
        {loading ? (
          <div className="w-full max-w-md">
            <SkeletonCards count={1} lid />
          </div>
        ) : !entry ? (
          <div className="text-center">
            <p className="text-sm text-muted">
              {skipped > 0 ? "That's everything else." : "Jar's empty. Go catch something."}
            </p>
            {skipped > 0 && (
              <>
                <p className="mt-1 text-sm text-muted">
                  {skipped === 1 ? "1 skipped entry is" : `${skipped} skipped entries are`} still
                  waiting in Sort.
                </p>
                <button
                  onClick={() => {
                    setCursor(0);
                    setSkipped(0);
                  }}
                  className="mt-3 min-h-11 px-2 text-sm text-copper-bright underline"
                >
                  Go back through them
                </button>
              </>
            )}
          </div>
        ) : (
          /* Keyed on the entry id so React remounts on advance — that resets
             the card's drag state for free, instead of an effect reaching in
             to zero it out after the fact. */
          <FocusCard
            key={entry._id}
            entry={entry}
            onKeep={handleKeep}
            onDiscard={handleDiscard}
          />
        )}
      </div>

      {/* One row, the same order as the actions on each card in the list. */}
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={() => setSendOpen(true)}
          disabled={!entry?.transcript}
          aria-haspopup="dialog"
          className="min-h-12 rounded-lg bg-copper text-sm font-bold text-on-copper hover:bg-copper-bright disabled:opacity-30"
        >
          Send…
        </button>
        <button
          onClick={handleKeep}
          disabled={!entry}
          className="min-h-12 rounded-lg border border-patina text-sm font-bold text-patina disabled:opacity-30"
        >
          Keep
        </button>
        <button
          onClick={handleDiscard}
          disabled={!entry}
          className="min-h-12 rounded-lg border border-surface-raised text-sm text-muted hover:text-ink disabled:opacity-30"
        >
          Delete
        </button>
      </div>

      <div className="mt-2 flex items-center justify-center">
        <button
          onClick={handleSkip}
          disabled={!entry}
          className="min-h-11 rounded-full px-4 text-sm text-muted hover:text-copper-bright disabled:opacity-30"
        >
          Skip for now →
        </button>
      </div>
      {sendOpen && entry && <SendSheet entry={entry} onClose={() => setSendOpen(false)} />}
      {/* Keyboard shortcuts only mean anything with a keyboard. */}
      <p className="mt-1 hidden text-center text-xs text-muted sm:block">K keep · D delete · S skip</p>
    </div>
  );
}

type FocusEntry = Doc<"entries"> & { audioUrl: string | null };

// Swipe right = Keep, left = Delete, alongside the buttons which stay as
// the explicit fallback affordance. Drag state lives here rather than in the
// parent so remounting on a new entry resets it — see the key at the call site.
const SWIPE_THRESHOLD = 80;

function FocusCard({
  entry,
  onKeep,
  onDiscard,
}: {
  entry: FocusEntry;
  onKeep: () => void | Promise<void>;
  onDiscard: () => void | Promise<void>;
}) {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [flying, setFlying] = useState<"keep" | "discard" | null>(null);
  const dragStartX = useRef<number | null>(null);
  const [editing, setEditing] = useState(false);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (flying) return;
    dragStartX.current = e.clientX;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragStartX.current === null) return;
    setDragX(e.clientX - dragStartX.current);
  }

  function onPointerUp() {
    if (dragStartX.current === null) return;
    dragStartX.current = null;
    setDragging(false);
    if (dragX > SWIPE_THRESHOLD) {
      setFlying("keep");
      setTimeout(() => void onKeep(), 180);
    } else if (dragX < -SWIPE_THRESHOLD) {
      setFlying("discard");
      setTimeout(() => void onDiscard(), 180);
    } else {
      setDragX(0);
    }
  }

  const offset = flying === "keep" ? 400 : flying === "discard" ? -400 : dragX;
  const intent =
    dragX > SWIPE_THRESHOLD / 2 || flying === "keep"
      ? "keep"
      : dragX < -SWIPE_THRESHOLD / 2 || flying === "discard"
        ? "discard"
        : null;

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        transform: `translateX(${offset}px) rotate(${offset / 20}deg)`,
        opacity: flying ? 0 : 1,
        transition: dragging ? "none" : "transform 0.18s ease, opacity 0.18s ease, border-color 0.18s ease",
      }}
      // touch-pan-y rather than touch-none: the browser keeps vertical
      // scrolling (so a long transcript is readable) while horizontal panning
      // stays ours. Pointer events still fire either way, so swipe works
      // across the whole card — including the transcript, which is most of
      // it. Stopping propagation on the text instead would have made the
      // biggest target un-swipeable.
      //
      // The cap is viewport-relative, not max-h-full: body is min-h-full (so
      // list screens can grow and scroll the page), which doesn't give a
      // definite height for a percentage cap to resolve against. The cap
      // leaves room for the header, the action grid, the Skip affordance and
      // the nav bar without any of them going below the fold — lower on a
      // phone, where the grid takes two rows.
      className={`flex max-h-[50vh] w-full max-w-md sm:max-h-[60vh] cursor-grab touch-pan-y flex-col rounded-b-lg rounded-t-2xl border border-t-[3px] bg-surface p-6 active:cursor-grabbing ${
        intent === "keep" ? "border-patina" : intent === "discard" ? "border-muted border-t-patina" : "border-surface-raised border-t-patina"
      }`}
    >
      {/* Colour alone carried the swipe intent, which is both a
          colour-blindness problem (the old gold vs red) and the only
          thing that made the gesture discoverable at all. */}
      <div
        aria-hidden
        className={`mb-2 h-5 text-sm font-medium transition-opacity ${
          intent === "keep"
            ? "text-patina opacity-100"
            : intent === "discard"
              ? "text-muted opacity-100"
              : "opacity-0"
        }`}
      >
        {intent === "keep" ? "Keep →" : intent === "discard" ? "← Delete" : ""}
      </div>
      <div className="mb-3 flex shrink-0 items-center gap-2 text-muted">
        {entry.captureMode === "voice" ? (
          <MicIcon size={16} />
        ) : entry.captureMode === "text" ? (
          <KeyboardIcon size={16} />
        ) : (
          <ChatBubbleIcon size={16} />
        )}
        <span className="text-xs">
          {new Date(entry.createdAt).toLocaleString()}
          {isEdited(entry) && " · Edited"}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {editing ? (
          <TranscriptEditor entry={entry} onDone={() => setEditing(false)} />
        ) : (
          <>
            <p className="whitespace-pre-wrap text-base">
              {entry.transcript ?? transcriptPlaceholder(entry.transcriptionStatus)}
            </p>
            <TranscriptActions entry={entry} onEdit={() => setEditing(true)} />
          </>
        )}
      </div>
      {entry.captureMode === "voice" && entry.audioUrl && (
        <div className="shrink-0">
          <AudioPlayer src={entry.audioUrl} />
        </div>
      )}
    </div>
  );
}
