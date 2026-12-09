"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { useRunAction, useToast } from "@/components/Toast";
import { MightGoToPicker } from "@/components/SendSheet";
import { asSendDestination, type SendDestination } from "@/lib/labels";

type EditableEntry = Pick<Doc<"entries">, "_id" | "transcript" | "transcriptionStatus" | "originalTranscript"> &
  Partial<Pick<Doc<"entries">, "title" | "note" | "mightGoTo">>;

// Matches the server's rule: there's nothing to correct until text exists.
export const canEditTranscript = (entry: EditableEntry): boolean =>
  entry.transcript !== null && entry.transcriptionStatus !== "pending";

export const isEdited = (entry: EditableEntry): boolean => entry.originalTranscript !== undefined;

/**
 * Inline correction for a misheard word or a typo. Search, the reminder and
 * Send all use this text, so a mistake used to be permanent everywhere.
 */
export function TranscriptEditor({
  entry,
  onDone,
  withDetails = false,
}: {
  entry: EditableEntry;
  onDone: () => void;
  // Also edit the optional title, note and "Might go to" (Sort's edit).
  withDetails?: boolean;
}) {
  const updateTranscript = useMutation(api.entries.updateTranscript);
  const updateDetails = useMutation(api.entries.updateDetails);
  const [value, setValue] = useState(entry.transcript ?? "");
  const [title, setTitle] = useState(entry.title ?? "");
  const [note, setNote] = useState(entry.note ?? "");
  const [mightGoTo, setMightGoTo] = useState<SendDestination | null>(asSendDestination(entry.mightGoTo));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (value.trim() === "") {
      setError("A transcript can't be empty. Cancel to keep the current one.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Only what changed is written, so saving untouched text never marks
      // the transcript as edited.
      if (value.trim() !== entry.transcript) {
        await updateTranscript({ entryId: entry._id, transcript: value });
      }
      const detailsChanged =
        title.trim() !== (entry.title ?? "") ||
        note.trim() !== (entry.note ?? "") ||
        mightGoTo !== (entry.mightGoTo ?? null);
      if (withDetails && detailsChanged) {
        await updateDetails({ entryId: entry._id, title, note, mightGoTo });
      }
      onDone();
    } catch (err) {
      console.error("Couldn't save transcript:", err);
      setError("Couldn't save your edit — try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    // Stops Triage's swipe handler from capturing the pointer, which would
    // swallow taps and text selection inside the editor.
    <div className="mt-2 w-full" onPointerDown={(e) => e.stopPropagation()}>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            onDone();
          }
        }}
        autoFocus
        aria-label="Edit transcript"
        rows={5}
        className="w-full resize-y rounded-lg border border-surface-raised bg-transparent p-3 text-base text-ink outline-none focus:border-patina"
      />
      {withDetails && (
        <div className="mt-3 space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm text-muted">Title (optional)</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-surface-raised bg-transparent px-3 text-base text-ink outline-none focus:border-patina"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-muted">Note (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="w-full resize-y rounded-lg border border-surface-raised bg-transparent px-3 py-2 text-base text-ink outline-none focus:border-patina"
            />
          </label>
          <div>
            <span className="mb-1 block text-sm text-muted">Might go to</span>
            <MightGoToPicker value={mightGoTo} onChange={setMightGoTo} />
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => void save()}
          disabled={saving}
          className="min-h-11 rounded-lg bg-copper px-4 text-sm font-medium text-on-copper disabled:opacity-30"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          onClick={onDone}
          disabled={saving}
          className="min-h-11 rounded-lg px-4 text-sm text-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-sm text-alert">
        {error}
      </p>
    </div>
  );
}

/** Edit, and Revert when there's an original to go back to. */
export function TranscriptActions({ entry, onEdit }: { entry: EditableEntry; onEdit: () => void }) {
  const revertTranscript = useMutation(api.entries.revertTranscript);
  const updateTranscript = useMutation(api.entries.updateTranscript);
  const runAction = useRunAction();
  const showToast = useToast();

  if (!canEditTranscript(entry)) return null;

  async function revert() {
    const edited = entry.transcript;
    const result = await runAction("Couldn't revert that — try again.", () =>
      revertTranscript({ entryId: entry._id }),
    );
    if (!result.ok || edited === null) return;
    // Reverting throws the edit away, so it gets an undo like everything else.
    showToast({
      message: "Back to the original transcript",
      durationMs: 6000,
      action: {
        label: "Undo",
        onClick: () =>
          void runAction("Couldn't restore your edit — try again.", () =>
            updateTranscript({ entryId: entry._id, transcript: edited }),
          ),
      },
    });
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" onPointerDown={(e) => e.stopPropagation()}>
      <button
        onClick={onEdit}
        className="min-h-11 rounded-lg border border-surface-raised px-4 text-sm text-muted hover:text-copper-bright"
      >
        Edit transcript
      </button>
      {isEdited(entry) && (
        <button
          onClick={() => void revert()}
          className="min-h-11 rounded-lg px-4 text-sm text-muted underline hover:text-copper-bright"
        >
          Revert to original
        </button>
      )}
    </div>
  );
}
