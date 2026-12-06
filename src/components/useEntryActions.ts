"use client";

import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { useRunAction, useToast } from "@/components/Toast";
import { STATUS_LABELS, destinationLabel, destinationUrl, type Destination } from "@/lib/labels";

type EntryId = Id<"entries">;

/**
 * Entry actions with the same feedback on every screen. Discard used to have
 * an undo toast in Triage and Archive but not Search; Restore confirmed
 * nothing anywhere. Same button, same behaviour, wherever it appears.
 */
export function useEntryActions() {
  const showToast = useToast();
  const runAction = useRunAction();
  const keepEntry = useMutation(api.entries.keepEntry);
  const discardEntry = useMutation(api.entries.discardEntry);
  const undoDiscard = useMutation(api.entries.undoDiscard);
  const returnToInboxMutation = useMutation(api.entries.returnToInbox);
  const markPromoted = useMutation(api.entries.markPromoted);

  async function restore(entryId: EntryId): Promise<void> {
    const result = await runAction("Couldn't restore that — try again.", () => undoDiscard({ entryId }));
    if (!result.ok) return;
    showToast({ message: result.value === "untriaged" ? "Restored to Sort" : `Restored to ${STATUS_LABELS[result.value]}` });
  }

  async function discard(entryId: EntryId): Promise<void> {
    const result = await runAction("Couldn't discard that — try again.", () => discardEntry({ entryId }));
    if (!result.ok) return;
    showToast({
      message: "Discarded — you can also restore it from Kept › Discarded for 30 days.",
      durationMs: 6000,
      action: { label: "Undo", onClick: () => void restore(entryId) },
    });
  }

  async function returnToInbox(entryId: EntryId): Promise<void> {
    const result = await runAction("Couldn't move that back to Sort — try again.", () =>
      returnToInboxMutation({ entryId }),
    );
    if (result.ok) showToast({ message: "Back in Sort" });
  }

  // Shows an Undo that puts the entry back in Sort. Used after decisions made
  // from Sort, where "undo" and "back to Sort" are the same thing.
  function offerUndoToInbox(entryId: EntryId, message: string, link?: { label: string; href: string }): void {
    showToast({
      message,
      link,
      durationMs: 6000,
      action: { label: "Undo", onClick: () => void returnToInbox(entryId) },
    });
  }

  async function keep(entryId: EntryId, { undoable = false } = {}): Promise<void> {
    const result = await runAction("Couldn't keep that — try again.", () => keepEntry({ entryId }));
    if (!result.ok) return;
    if (undoable) offerUndoToInbox(entryId, "Kept");
    else showToast({ message: "Kept" });
  }

  async function sendViaClipboard(entry: Pick<Doc<"entries">, "_id" | "transcript">, destination: Destination) {
    if (!entry.transcript) return;
    const entryId = entry._id;
    const label = destinationLabel(destination);

    // The clipboard IS the handoff to the other app, so a failed copy must not
    // mark the entry promoted — and must not fail silently either. writeText
    // rejects on a non-secure context, a denied permission, or an iOS Safari
    // gesture-window miss, and an unhandled rejection here just looks like a
    // dead button.
    try {
      await navigator.clipboard.writeText(entry.transcript);
    } catch {
      showToast({ message: `Couldn't copy to clipboard — ${label} wasn't updated` });
      return;
    }

    // The text is already on the clipboard, so say that too — otherwise a
    // failed mark reads as if the whole send failed.
    const result = await runAction(`Copied, but couldn't mark it sent to ${label} — try again.`, () =>
      markPromoted({ entryId, destination }),
    );
    if (!result.ok) return;
    // Saves the manual app switch. Opens in a new tab so Sort stays put.
    const url = destinationUrl(destination);
    offerUndoToInbox(entryId, `Copied — paste into ${label}`, url ? { label: `Open ${label}`, href: url } : undefined);
  }

  return { keep, discard, restore, returnToInbox, offerUndoToInbox, sendViaClipboard, runAction, showToast };
}
