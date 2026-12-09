"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { MicIcon, KeyboardIcon, ChatBubbleIcon } from "@/components/icons";
import { AudioPlayer } from "@/components/AudioPlayer";
import { discardCountdown, formatTimestamp } from "@/lib/format";
import { STATUS_LABELS, destinationLabel } from "@/lib/labels";
import { TranscriptActions, TranscriptEditor, isEdited } from "@/components/TranscriptEditor";

export type EntryWithAudio = Doc<"entries"> & { audioUrl: string | null };

function CaptureModeIcon({ mode }: { mode: Doc<"entries">["captureMode"] }) {
  if (mode === "voice") return <MicIcon size={16} />;
  if (mode === "text") return <KeyboardIcon size={16} />;
  return <ChatBubbleIcon size={16} />;
}

export function transcriptPlaceholder(status: Doc<"entries">["transcriptionStatus"]): string {
  if (status === "failed") return "(couldn't transcribe — audio available)";
  // Not the same as failed: nothing is wrong with the audio, AssemblyAI just
  // hadn't finished (or its result couldn't be read) when we last checked.
  // Worded so it doesn't read as broken, and paired with a retry once the
  // card is expanded.
  if (status === "timed_out") return "(transcription didn't finish — audio is still here)";
  return "Transcribing…";
}

function transcriptText(entry: EntryWithAudio): string {
  return entry.transcript ?? transcriptPlaceholder(entry.transcriptionStatus);
}

function RetryTranscription({ entryId }: { entryId: Doc<"entries">["_id"] }) {
  const retryTranscription = useMutation(api.entries.retryTranscription);
  const [state, setState] = useState<"idle" | "retrying" | "error">("idle");

  async function handleRetry() {
    setState("retrying");
    try {
      // On success the entry flips to "pending" reactively and this unmounts,
      // so there's no success state to show here.
      await retryTranscription({ entryId });
    } catch (err) {
      console.error("Retry transcription failed:", err);
      setState("error");
    }
  }

  return (
    <div className="mt-3">
      <button
        onClick={handleRetry}
        disabled={state === "retrying"}
        className="min-h-11 rounded-lg border border-surface-raised px-4 text-sm text-muted hover:text-copper-bright disabled:opacity-30"
      >
        Try transcribing again
      </button>
      <p role="status" aria-live="polite" className="mt-1 text-xs text-muted">
        {state === "error" && "Couldn't start the retry — try again in a moment."}
      </p>
    </div>
  );
}

/**
 * One captured thought, collapsed to two lines until tapped.
 *
 * Expanding is the only way to read a long transcript or replay a voice memo
 * once it has left Triage — before this existed, keeping a memo meant never
 * seeing past its first two lines again, which also made the README's
 * "garbled transcript? the audio is still there" fallback unreachable.
 */
export function EntryCard({
  entry,
  actions,
  showStatus = false,
  initiallyExpanded = false,
  editing: editingProp,
  onEditingChange,
  editDetails = false,
  lid = false,
}: {
  entry: EntryWithAudio;
  actions?: ReactNode;
  showStatus?: boolean;
  initiallyExpanded?: boolean;
  // Optional control from outside, so a card action (Sort's ⋯) can open the
  // editor without the card having to be expanded first.
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  // Sort's edit also covers title, note and "Might go to".
  editDetails?: boolean;
  // Sort's cards wear the patina jar lid: they're what's in the jar.
  lid?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [editingState, setEditingState] = useState(false);
  const editing = editingProp ?? editingState;
  const setEditing = onEditingChange ?? setEditingState;
  // Read once per mount: a countdown in days doesn't need to tick live.
  const [now] = useState(() => Date.now());
  const text = transcriptText(entry);
  const isVoice = entry.captureMode === "voice";
  // Retention clears the blob 30 days after triage but keeps the transcript,
  // so an expanded old voice memo needs to explain the missing player rather
  // than just not having one.
  const audioExpired = isVoice && entry.audioUrl === null && entry.audioDeletedAt !== null;

  return (
    <div
      className={`border border-surface-raised bg-surface p-3 ${
        lid ? "rounded-b-lg rounded-t-2xl border-t-[3px] border-t-patina" : "rounded-lg"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 text-muted">
          <CaptureModeIcon mode={entry.captureMode} />
        </div>
        {editing ? (
          <div className="min-w-0 flex-1">
            <TranscriptEditor entry={entry} withDetails={editDetails} onDone={() => setEditing(false)} />
          </div>
        ) : (
          <button
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="min-w-0 flex-1 text-left"
          >
            {entry.title && <p className="mb-0.5 text-base font-semibold">{entry.title}</p>}
            <p className={`text-base ${expanded ? "whitespace-pre-wrap" : "line-clamp-2"}`}>{text}</p>
            {expanded && entry.note && (
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted">Note: {entry.note}</p>
            )}
            <p className="mt-1 text-xs text-muted">
              {formatTimestamp(entry.createdAt)}
              {/* Only a hint, and only while it's still waiting in Sort. */}
              {entry.status === "untriaged" && entry.mightGoTo && ` · Might go to ${destinationLabel(entry.mightGoTo)}`}
              {showStatus && entry.status !== "promoted" && ` · ${STATUS_LABELS[entry.status]}`}
              {/* "Where did I send that?" is exactly the gap this app covers, so
                  a sent entry always names its destination, not just in Search. */}
              {entry.status === "promoted" &&
                (entry.promotedTo ? ` · Sent to ${destinationLabel(entry.promotedTo)}` : ` · ${STATUS_LABELS.promoted}`)}
              {/* A hidden deadline made visible: how long Restore still works. */}
              {entry.status === "discarded" &&
                entry.discardedAt !== null &&
                ` · ${discardCountdown(entry.discardedAt, now)}`}
              {isEdited(entry) && " · Edited"}
              {!expanded && " · tap to expand"}
            </p>
          </button>
        )}
      </div>
      {/* Below the text rather than beside it: full-size tap targets next to
          the transcript would squeeze it to a sliver on a phone. */}
      {actions && <div className="mt-1 flex flex-wrap items-center justify-end gap-1">{actions}</div>}

      {expanded && entry.status === "promoted" && entry.promotedTo && entry.promotedUrl && (
        <a
          href={entry.promotedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-11 items-center text-sm text-copper-bright underline"
        >
          View in {destinationLabel(entry.promotedTo)}
        </a>
      )}
      {expanded && !editing && <TranscriptActions entry={entry} onEdit={() => setEditing(true)} />}
      {expanded && isVoice && entry.audioUrl && <AudioPlayer src={entry.audioUrl} />}
      {expanded && entry.transcriptionStatus === "timed_out" && entry.audioStorageId !== null && (
        <RetryTranscription entryId={entry._id} />
      )}
      {expanded && audioExpired && (
        <p className="mt-3 text-xs text-muted">Audio was cleared 30 days after triage.</p>
      )}
    </div>
  );
}

/**
 * Placeholder cards while a list loads, shaped like the real ones. Static on
 * purpose (the README rules out autoplay animation), and nothing in them is
 * tappable, so there are no live buttons under a "Loading…".
 */
export function SkeletonCards({ count = 3, lid = false }: { count?: number; lid?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-2">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden
          className={`border border-surface-raised bg-surface p-3 ${
            lid ? "rounded-b-lg rounded-t-2xl border-t-[3px] border-t-patina" : "rounded-lg"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 h-4 w-4 shrink-0 rounded bg-surface-raised" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-11/12 rounded bg-surface-raised" />
              <div className="h-4 w-2/3 rounded bg-surface-raised" />
              <div className="h-3 w-1/3 rounded bg-surface-raised/60" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
