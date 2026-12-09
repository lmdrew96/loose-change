"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  addPendingCapture,
  appendRecordingChunk,
  cancelInProgressRecording,
  clearDraftText,
  finalizeInProgressRecording,
  getDraftText,
  getOwnPendingCaptures,
  isStuck,
  saveDraftText,
  startInProgressRecording,
  subscribePendingCaptures,
} from "@/lib/offlineQueue";
import { syncPendingCaptures } from "@/lib/syncEngine";
import {
  START_VIBRATION,
  STOP_VIBRATION,
  playTone,
  primeTones,
  useWakeLock,
  vibrate,
} from "@/lib/recordingFeedback";
import { SHARE_PARAMS, buildSharedTranscript } from "@/lib/share";
import { useToast } from "@/components/Toast";
import { MicIcon, StopIcon, CheckIcon, KeyboardIcon, XIcon } from "@/components/icons";
import { AppNav, SettingsLink } from "@/components/AppNav";
import { MightGoToPicker } from "@/components/SendSheet";
import type { SendDestination } from "@/lib/labels";

type View = "voice-idle" | "voice-recording" | "saved" | "text";

// How often MediaRecorder flushes a chunk during recording. Chunks are
// persisted to IndexedDB as they arrive, so at most this much trailing audio
// is at risk if the app is killed mid-recording.
const RECORDING_TIMESLICE_MS = 5000;

// How long to wait after the last keystroke before persisting the text
// draft — frequent enough that little typing is at risk, infrequent enough
// to not hammer IndexedDB on every keystroke.
const DRAFT_SAVE_DEBOUNCE_MS = 800;

// Whether "Add details" is open, remembered per device: some people always
// want the fields, most never do.
const DETAILS_OPEN_KEY = "loose-change:details-open";

function readDetailsOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(DETAILS_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// How long you've been recording. Without it there's no sense of scale at all
// — you tap stop having no idea whether that was 20 seconds or four minutes,
// which is exactly the thing an ADHD brain doesn't supply on its own.
//
// Its own component so it's mounted only while recording: state starts at zero
// by construction instead of an effect reaching in to reset it. Ticks off a
// start timestamp rather than accumulating, so a throttled background tab
// doesn't drift.
function RecordingTimer() {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const id = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
    return () => clearInterval(id);
  }, []);

  return (
    <p aria-hidden className="text-sm tabular-nums text-muted">
      {formatElapsed(elapsedMs)}
    </p>
  );
}

// A coin dropping into the jar: what "saved" looks like. Mounted only for the
// moment after a save, so the animation plays once per capture. Decorative
// (the "Saved ✓" text carries the news) and hidden entirely under
// prefers-reduced-motion — see .coin-drop in globals.css.
function CoinDrop() {
  return (
    <span aria-hidden className="relative inline-block h-10 w-8 align-middle">
      <span className="coin coin-drop absolute left-1/2 top-0 -ml-2 h-4 w-4 rounded-full" />
      <svg viewBox="0 0 32 40" className="absolute inset-0 h-full w-full text-patina" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 12h14M10 12c-3 3-4 7-4 12v6a6 6 0 0 0 6 6h8a6 6 0 0 0 6-6v-6c0-5-1-9-4-12" strokeLinecap="round" />
        <path d="M8 8h16v4H8z" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function RecordScreen() {
  const [view, setView] = useState<View>("voice-idle");
  const [micError, setMicError] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");
  const [textSaved, setTextSaved] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(readDetailsOpen);
  const [detailTitle, setDetailTitle] = useState("");
  const [detailNote, setDetailNote] = useState("");
  const [mightGoTo, setMightGoTo] = useState<SendDestination | null>(null);
  const [syncCounts, setSyncCounts] = useState({ waiting: 0, stuck: 0 });
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pendingAppendsRef = useRef<Promise<void>[]>([]);
  const recordingLocalIdRef = useRef<string | null>(null);
  const cancelledRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Released on stop, cancel and unmount by the hook itself.
  useWakeLock(view === "voice-recording");

  useEffect(() => {
    if (view === "text") textareaRef.current?.focus();
  }, [view]);

  useEffect(() => {
    if (view !== "saved") return;
    const timer = setTimeout(() => setView("voice-idle"), 1200);
    return () => clearTimeout(timer);
  }, [view]);

  const showToast = useToast();

  // Two ways in through the URL:
  // - the OS share sheet (manifest share_target) hands over title/text/url,
  //   which become one text capture through the normal offline queue;
  // - the "Type a thought" home-screen shortcut opens text mode.
  // Record is the target rather than a route of its own because its shell is
  // the one the service worker keeps for offline starts, so a share with no
  // signal still lands and queues. Signed out, Clerk's redirect carries the
  // query string through sign-in and back here.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shared = buildSharedTranscript({
      title: params.get(SHARE_PARAMS.title),
      text: params.get(SHARE_PARAMS.text),
      url: params.get(SHARE_PARAMS.url),
    });
    const wantsText = params.get("mode") === "text";
    if (shared === null && !wantsText) return;

    // Cleared before saving, so a reload (or Strict Mode's second run) can't
    // queue the same share twice.
    window.history.replaceState(null, "", "/");

    const landOn: Promise<View> =
      shared === null
        ? Promise.resolve("text")
        : addPendingCapture({
            localId: crypto.randomUUID(),
            captureMode: "text",
            transcript: shared,
            capturedAt: Date.now(),
          }).then(() => {
            void syncPendingCaptures();
            return "saved";
          });
    landOn
      .then(setView)
      .catch((err) => {
        console.error("Couldn't save shared text:", err);
        showToast({ message: "Couldn't save what you shared — try sharing it again." });
      });
  }, [showToast]);

  // Restore an unsaved draft left behind by a previous session (e.g. the
  // user navigated away or the app closed before tapping Save).
  useEffect(() => {
    getDraftText().then((draft) => {
      if (draft) setTextValue(draft);
    });
  }, []);

  // Reflects captures still sitting in IndexedDB, split so a capture that keeps
  // failing doesn't masquerade as one merely waiting for signal — a "pending"
  // count that never goes down teaches you to ignore it.
  useEffect(() => {
    function refresh() {
      void getOwnPendingCaptures().then((captures) => {
        const stuck = captures.filter(isStuck).length;
        setSyncCounts({ waiting: captures.length - stuck, stuck });
      });
    }
    refresh();
    return subscribePendingCaptures(refresh);
  }, []);

  // Debounce-persist the draft as the user types, so it survives navigating
  // away or the app closing before Save is tapped.
  useEffect(() => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => {
      if (textValue.trim()) void saveDraftText(textValue);
      else void clearDraftText();
    }, DRAFT_SAVE_DEBOUNCE_MS);
    return () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    };
  }, [textValue]);

  async function startRecording() {
    setMicError(null);
    primeTones();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const localId = crypto.randomUUID();
      const startedAt = Date.now();
      pendingAppendsRef.current = [];
      recordingLocalIdRef.current = localId;
      cancelledRef.current = false;

      // mimeType isn't reliably populated until the recorder actually starts,
      // so the in-progress record is created from onstart rather than before
      // recorder.start() — offlineQueue serializes this against chunk
      // appends, so no chunk can arrive before the record exists.
      recorder.onstart = () => {
        // Confirmation that it's actually listening, for when the screen
        // can't be looked at. Fired here rather than on tap so a mic failure
        // never buzzes as if it had started.
        vibrate(START_VIBRATION);
        playTone("start");
        pendingAppendsRef.current.push(
          startInProgressRecording(localId, recorder.mimeType || "audio/webm", startedAt),
        );
      };
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          pendingAppendsRef.current.push(appendRecordingChunk(localId, e.data));
        }
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        await Promise.all(pendingAppendsRef.current);
        if (cancelledRef.current) {
          await cancelInProgressRecording(localId);
          setView("voice-idle");
          return;
        }
        const saved = await finalizeInProgressRecording(localId);
        if (saved) {
          // Nothing on cancel — only a saved memo gets the "done" pattern.
          vibrate(STOP_VIBRATION);
          playTone("stop");
          void syncPendingCaptures();
          setView("saved");
        } else {
          setView("voice-idle");
        }
      };
      recorder.start(RECORDING_TIMESLICE_MS);
      mediaRecorderRef.current = recorder;
      setView("voice-recording");
    } catch (err) {
      // Says what to do next, not just that it failed. NotFoundError means
      // there's no microphone at all, which no permission change will fix.
      const name = err instanceof DOMException ? err.name : "";
      setMicError(
        name === "NotFoundError"
          ? "No microphone found. Connect one, or use text mode (keyboard icon, top right)."
          : "Loose Change needs your microphone. Allow it in your browser's site settings (the icon beside the address bar, or your phone's app settings), then try again.",
      );
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  function cancelRecording() {
    cancelledRef.current = true;
    mediaRecorderRef.current?.stop();
  }

  function toggleDetails() {
    const next = !detailsOpen;
    setDetailsOpen(next);
    try {
      localStorage.setItem(DETAILS_OPEN_KEY, next ? "1" : "0");
    } catch {
      // Non-fatal: it just won't be remembered.
    }
  }

  // The text is the only thing Save needs. Details ride along when filled in
  // and are cleared with the text, ready for the next thought.
  async function saveText() {
    const transcript = textValue.trim();
    if (!transcript) return;
    await addPendingCapture({
      localId: crypto.randomUUID(),
      captureMode: "text",
      transcript,
      capturedAt: Date.now(),
      title: detailTitle.trim() || undefined,
      note: detailNote.trim() || undefined,
      mightGoTo: mightGoTo ?? undefined,
    });
    void syncPendingCaptures();
    await clearDraftText();
    setTextValue("");
    setDetailTitle("");
    setDetailNote("");
    setMightGoTo(null);
    setTextSaved(true);
    setTimeout(() => setTextSaved(false), 1200);
    textareaRef.current?.focus();
  }

  if (view === "text") {
    return (
      <>
      <main className="flex flex-1 flex-col bg-page p-6 text-ink">
        <div className="flex justify-end">
          <button
            onClick={() => setView("voice-idle")}
            aria-label="Back to voice capture"
            className="rounded-full p-3 text-muted hover:text-ink"
          >
            <MicIcon />
          </button>
        </div>
        <textarea
          ref={textareaRef}
          value={textValue}
          onChange={(e) => setTextValue(e.target.value)}
          // ⌘/Ctrl+Enter saves; a plain Enter is still a newline.
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void saveText();
            }
          }}
          placeholder="What's on your mind..."
          className="mt-4 flex-1 resize-none bg-transparent text-lg outline-none placeholder:text-muted"
        />
        <div className="mt-2">
          <button
            type="button"
            onClick={toggleDetails}
            aria-expanded={detailsOpen}
            aria-controls="capture-details"
            className="min-h-11 text-sm text-muted hover:text-copper-bright"
          >
            {detailsOpen ? "Hide details" : "Add details (optional)"}
          </button>
          {detailsOpen && (
            <div id="capture-details" className="mt-2 space-y-3">
              <div>
                <span className="mb-1 block text-sm text-muted">Might go to</span>
                <MightGoToPicker value={mightGoTo} onChange={setMightGoTo} />
              </div>
              <label className="block">
                <span className="mb-1 block text-sm text-muted">Title</span>
                <input
                  value={detailTitle}
                  onChange={(e) => setDetailTitle(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-surface-raised bg-transparent px-3 text-base text-ink outline-none focus:border-patina"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm text-muted">Note / context</span>
                <textarea
                  value={detailNote}
                  onChange={(e) => setDetailNote(e.target.value)}
                  rows={2}
                  className="w-full resize-y rounded-lg border border-surface-raised bg-transparent px-3 py-2 text-base text-ink outline-none focus:border-patina"
                />
              </label>
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={saveText}
            disabled={!textValue.trim()}
            className="flex-1 rounded-lg bg-copper py-3 font-bold text-on-copper hover:bg-copper-bright disabled:opacity-30"
          >
            {textSaved ? "Saved ✓" : "Save"}
          </button>
          {/* The jar sits beside Save (copper on copper would hide the coin).
              Its slot is always reserved so saving doesn't shift the button. */}
          <span className="w-8 shrink-0">{textSaved && <CoinDrop />}</span>
        </div>
      </main>
      <AppNav />
      </>
    );
  }

  return (
    <>
    <main className="flex flex-1 flex-col bg-page p-4">
      {/* In normal flow rather than absolutely placed: with Settings named
          (not an icon), a centred title on top of it collided on a phone.
          The untriaged count used to sit here as an inbox icon; it's on the
          Sort tab now, the same on every screen. */}
      <div className="flex items-start justify-between">
        <div className="flex flex-col items-start gap-0.5">
          <SettingsLink />
          {syncCounts.waiting > 0 && (
            <span className="pl-2 text-xs text-muted">{syncCounts.waiting} pending sync</span>
          )}
          {/* Plain text, not an alert — no red badges per the README. The detail
              and the discard live in Settings, keeping Record to one action. */}
          {syncCounts.stuck > 0 && (
            <Link href="/settings#stuck-captures" className="inline-flex min-h-11 items-center pl-2 text-xs text-muted underline hover:text-copper-bright">
              {syncCounts.stuck === 1 ? "1 capture couldn't sync" : `${syncCounts.stuck} captures couldn't sync`}
            </Link>
          )}
        </div>
        <button
          onClick={() => setView("text")}
          aria-label="Switch to text capture"
          className="rounded-full p-3 text-muted hover:text-copper-bright"
        >
          <KeyboardIcon />
        </button>
      </div>

      <h1 className="font-heading mt-2 text-center text-4xl text-copper-bright">Loose Change</h1>

      <div className="flex flex-1 flex-col items-center justify-center gap-4">
      <button
        onClick={view === "voice-recording" ? stopRecording : startRecording}
        aria-label={view === "voice-recording" ? "Stop recording" : "Start recording"}
        // Always the copper coin. Recording adds a patina ring (and the stop
        // icon), so the state never rests on colour alone and copper stays
        // the only loud colour on the screen.
        className={`coin flex h-32 w-32 items-center justify-center rounded-full transition-[filter] ${
          view === "voice-recording"
            ? "ring-4 ring-patina ring-offset-4 ring-offset-page motion-safe:animate-pulse"
            : "hover:brightness-110"
        }`}
      >
        {view === "saved" ? (
          <CheckIcon />
        ) : view === "voice-recording" ? (
          <StopIcon />
        ) : (
          <MicIcon size={40} />
        )}
      </button>

      {view === "voice-recording" && <RecordingTimer />}

      {view === "voice-recording" && (
        <button
          onClick={cancelRecording}
          aria-label="Cancel recording without saving"
          className="flex items-center gap-1.5 rounded-full p-3 text-sm text-muted hover:text-alert"
        >
          <XIcon size={16} />
          Cancel
        </button>
      )}

      {view === "saved" && (
        <p className="flex items-center gap-2 text-sm text-copper-bright">
          Saved ✓ <CoinDrop />
        </p>
      )}
      {micError && (
        <div role="alert" className="flex max-w-sm flex-col items-center gap-2 text-center">
          <p className="text-sm text-alert">{micError}</p>
          <button
            onClick={startRecording}
            className="min-h-11 rounded-lg border border-surface-raised px-4 text-sm text-muted hover:text-copper-bright"
          >
            Try again
          </button>
        </div>
      )}
      </div>
    </main>
    <AppNav />
    </>
  );
}
