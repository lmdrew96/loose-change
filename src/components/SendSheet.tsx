"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useAction } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { useToast } from "@/components/Toast";
import { SEND_DESTINATIONS, KINDLING_KIND_OPTIONS, type SendDestination, type KindlingKind } from "@/lib/labels";

type SendableEntry = Pick<Doc<"entries">, "_id" | "transcript" | "title" | "note" | "mightGoTo">;

const fieldClass =
  "w-full rounded-lg border border-olive bg-transparent px-3 text-base text-neutral-100 outline-none placeholder:text-beaver focus:border-gold";

/** "2026-12-10" → the end of that day in this device's timezone, as UTC. */
const endOfLocalDay = (date: string): string => new Date(`${date}T23:59:00`).toISOString();

/**
 * Sending is the thought-out half of the app: pick where it goes, tidy the
 * text, then write it into that app for real. The capture itself is never
 * changed; what you edit here is only what gets sent.
 */
export function SendSheet({
  entry,
  onClose,
}: {
  entry: SendableEntry;
  onClose: () => void;
}) {
  const sendEntry = useAction(api.send.sendEntry);
  const showToast = useToast();
  const titleId = useId();

  // The capture's "Might go to" hint pre-selects; it never sends on its own.
  const [destination, setDestination] = useState<SendDestination | null>(entry.mightGoTo ?? null);
  const [text, setText] = useState(entry.transcript ?? "");
  const [title, setTitle] = useState(entry.title ?? "");
  const [note, setNote] = useState(entry.note ?? "");
  const [softDate, setSoftDate] = useState("");
  const [kind, setKind] = useState<KindlingKind>("other");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ message: string; needsConnection: boolean } | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !sending) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, sending]);

  const label = SEND_DESTINATIONS.find((d) => d.id === destination)?.label ?? "";
  const missingDate = destination === "controlledchaos" && softDate === "";
  const canSend = destination !== null && text.trim() !== "" && !missingDate && !sending;

  async function send() {
    if (!destination || !canSend) return;
    setSending(true);
    setError(null);
    try {
      const result = await sendEntry({
        entryId: entry._id,
        destination,
        text,
        title: title.trim() || undefined,
        note: note.trim() || undefined,
        targetDate: destination === "controlledchaos" ? endOfLocalDay(softDate) : undefined,
        kind: destination === "kindling" ? kind : undefined,
      });
      if (!result.ok) {
        setError({ message: result.error, needsConnection: result.needsConnection ?? false });
        return;
      }
      onClose();
      showToast({
        message: result.alreadyThere ? `It was already in ${result.label}, so it's marked as sent` : `Sent to ${result.label}`,
        link: result.url ? { label: `View in ${result.label}`, href: result.url } : undefined,
        durationMs: 8000,
      });
    } catch (err) {
      console.error("Send failed:", err);
      setError({ message: `Couldn't send to ${label}. Check your connection and try again.`, needsConnection: false });
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={() => !sending && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        // Stops focus mode's swipe handler from treating taps in here as a drag.
        onPointerDown={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-olive bg-jungle p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-neutral-100 sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="font-heading text-xl">
            Send to…
          </h2>
          <button
            onClick={onClose}
            disabled={sending}
            className="min-h-11 rounded-lg px-3 text-sm text-beaver hover:text-neutral-100 disabled:opacity-30"
          >
            Cancel
          </button>
        </div>

        <div className="mb-4 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Where it goes">
          {SEND_DESTINATIONS.map((d) => (
            <button
              key={d.id}
              role="radio"
              aria-checked={destination === d.id}
              onClick={() => {
                setDestination(d.id);
                setError(null);
              }}
              className={`min-h-12 rounded-lg px-2 text-sm ${
                destination === d.id ? "bg-gold font-medium text-jungle" : "border border-olive text-beaver hover:text-gold"
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <label className="mb-3 block">
          <span className="mb-1 block text-sm text-beaver">Text</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            className={`${fieldClass} resize-y py-2`}
          />
          <span className="mt-1 block text-xs text-beaver">Your capture stays as it was. Only this copy is sent.</span>
        </label>

        <label className="mb-3 block">
          <span className="mb-1 block text-sm text-beaver">Title (optional)</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Uses the first line if left empty"
            className={`${fieldClass} min-h-11`}
          />
        </label>

        <label className="mb-3 block">
          <span className="mb-1 block text-sm text-beaver">Note (optional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={`${fieldClass} resize-y py-2`} />
        </label>

        {destination === "kindling" && (
          <label className="mb-3 block">
            <span className="mb-1 block text-sm text-beaver">Kind of idea</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as KindlingKind)}
              className={`${fieldClass} min-h-11 bg-jungle`}
            >
              {KINDLING_KIND_OPTIONS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {destination === "controlledchaos" && (
          <label className="mb-3 block">
            <span className="mb-1 block text-sm text-beaver">Soft date: when you&rsquo;d like it done (not a deadline)</span>
            <input
              type="date"
              value={softDate}
              onChange={(e) => setSoftDate(e.target.value)}
              required
              className={`${fieldClass} min-h-11`}
            />
          </label>
        )}

        {error && (
          <div role="alert" className="mb-3 rounded-lg border border-olive p-3 text-sm">
            <p>{error.message}</p>
            {error.needsConnection && (
              <Link href="/settings#connections" className="mt-1 inline-flex min-h-11 items-center text-gold underline">
                Open Settings
              </Link>
            )}
          </div>
        )}

        <button
          onClick={() => void send()}
          disabled={!canSend}
          className="min-h-12 w-full rounded-lg bg-gold font-medium text-jungle disabled:opacity-30"
        >
          {sending
            ? `Sending to ${label}…`
            : destination === null
              ? "Pick where it goes"
              : missingDate
                ? "Pick a soft date first"
                : error
                  ? "Retry"
                  : `Send to ${label}`}
        </button>
      </div>
    </div>
  );
}

/**
 * "Might go to": a hint for later, not a send. Tapping the chosen app again
 * clears it.
 */
export function MightGoToPicker({
  value,
  onChange,
}: {
  value: SendDestination | null;
  onChange: (value: SendDestination | null) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Might go to" className="flex flex-wrap gap-2">
      {SEND_DESTINATIONS.map((d) => (
        <button
          key={d.id}
          type="button"
          role="radio"
          aria-checked={value === d.id}
          onClick={() => onChange(value === d.id ? null : d.id)}
          className={`min-h-11 rounded-full px-3 text-sm ${
            value === d.id ? "bg-gold font-medium text-jungle" : "border border-olive text-beaver hover:text-gold"
          }`}
        >
          {d.label}
        </button>
      ))}
    </div>
  );
}
