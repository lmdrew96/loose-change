"use client";

import { useEffect, useState } from "react";
import { useClerk, useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { StuckCaptures } from "@/components/StuckCaptures";
import { ExportCaptures } from "@/components/ExportCaptures";
import { ReminderSettings } from "@/components/ReminderSettings";
import { SendConnections } from "@/components/SendConnections";
import { getOwnPendingCaptures } from "@/lib/offlineQueue";
import { STATUS_LABELS } from "@/lib/labels";
import { setTonesEnabled, useTonesEnabled } from "@/lib/recordingFeedback";
import { setTheme, useThemePreference, type ThemePreference } from "@/lib/theme";
import { getExistingPushSubscription, isPushSupported, subscribeToPush } from "@/lib/push";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "Match my device" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light (Polished)" },
];

// Per device, like the record tones: a phone and a laptop can differ.
function AppearanceSettings() {
  const theme = useThemePreference();
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-sm font-medium text-muted">Appearance</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour theme">
        {THEME_OPTIONS.map((option) => {
          const active = theme === option.value;
          return (
            <button
              key={option.value}
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(option.value)}
              className={`min-h-11 rounded-full px-4 text-sm ${
                active ? "border border-patina bg-surface-raised font-bold text-ink" : "border border-surface-raised text-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function SettingsScreen() {
  const { isAuthenticated } = useConvexAuth();
  const { signOut } = useClerk();
  const { user } = useUser();
  const getOrCreateMcpToken = useMutation(api.mcpTokens.getOrCreateMcpToken);
  const regenerateMcpToken = useMutation(api.mcpTokens.regenerateMcpToken);
  const [token, setToken] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  // Set when signing out would leave this account's captures unsynced.
  const [unsyncedAtSignOut, setUnsyncedAtSignOut] = useState<number | null>(null);

  const tonesEnabled = useTonesEnabled();
  const stats = useQuery(api.entries.getStats, isAuthenticated ? {} : "skip");
  const vapidPublicKey = useQuery(api.pushData.getVapidPublicKey, isAuthenticated ? {} : "skip");
  const subscribePush = useMutation(api.pushData.subscribe);
  const unsubscribePush = useMutation(api.pushData.unsubscribe);
  // null until the initial support/subscription check resolves — doubles as
  // the "is push even supported" gate for rendering the section at all.
  const [pushEnabled, setPushEnabled] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  // This device's subscription, which is what a reminder schedule belongs to.
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    getOrCreateMcpToken({})
      .then(setToken)
      .catch((err) => {
        console.error("Couldn't load MCP token:", err);
        setTokenError("Couldn't load your MCP URL — reload the page to try again.");
      });
  }, [isAuthenticated, getOrCreateMcpToken]);

  useEffect(() => {
    if (!isPushSupported()) return;
    let cancelled = false;
    getExistingPushSubscription()
      .then((sub) => {
        if (cancelled) return;
        setPushEnabled(sub !== null);
        setPushEndpoint(sub?.endpoint ?? null);
      })
      .catch((err) => console.error("Couldn't check push subscription:", err));
    return () => {
      cancelled = true;
    };
  }, []);

  const mcpUrl = token && typeof window !== "undefined" ? `${window.location.origin}/${token}/mcp` : null;

  async function handleCopy() {
    if (!mcpUrl) return;
    // Same reasoning as Triage's handoff: writeText can reject, and an
    // unhandled rejection reads as a dead button. The URL is selectable above,
    // so say so rather than leaving the user stuck.
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    setTimeout(() => setCopyState("idle"), 3000);
  }

  async function handleRegenerate() {
    setTokenError(null);
    try {
      setToken(await regenerateMcpToken({}));
    } catch (err) {
      console.error("Couldn't regenerate MCP token:", err);
      setTokenError("Couldn't regenerate — your current URL still works. Try again.");
    }
    setConfirmingRegenerate(false);
  }

  async function handleSignOut() {
    let unsynced = 0;
    try {
      unsynced = (await getOwnPendingCaptures()).length;
    } catch (err) {
      // Can't read the queue — nothing to warn about that we know of.
      console.error("Couldn't check for unsynced captures:", err);
    }
    if (unsynced > 0) setUnsyncedAtSignOut(unsynced);
    else void signOut({ redirectUrl: "/sign-in" });
  }

  async function handleTogglePush() {
    setPushError(null);
    setPushBusy(true);
    try {
      if (pushEnabled) {
        const sub = await getExistingPushSubscription();
        if (sub) {
          await sub.unsubscribe();
          await unsubscribePush({ endpoint: sub.endpoint });
        }
        setPushEnabled(false);
        setPushEndpoint(null);
        return;
      }

      if (!vapidPublicKey) {
        setPushError("Not ready yet — try again in a moment.");
        return;
      }
      // Once blocked, the browser won't ask again, so say where to undo it.
      const permission =
        Notification.permission === "denied" ? "denied" : await Notification.requestPermission();
      if (permission !== "granted") {
        setPushError(
          "Notifications are blocked for Loose Change. To turn them back on, allow notifications in your browser's site settings (the icon beside the address bar) — or, for the installed app, in your phone's notification settings — then try again.",
        );
        return;
      }
      const sub = await subscribeToPush(vapidPublicKey);
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Push subscription missing endpoint/keys");
      }
      await subscribePush({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      setPushEnabled(true);
      setPushEndpoint(json.endpoint);
    } catch {
      setPushError("Couldn't update reminder notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col bg-page p-6 text-ink">
      <header className="mb-6">
        <h1 className="font-heading text-2xl">Settings</h1>
      </header>

      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium text-muted">Account</h2>
        <p className="mb-3 text-sm">{user?.primaryEmailAddress?.emailAddress}</p>
        {unsyncedAtSignOut === null ? (
          <button onClick={handleSignOut} className="min-h-11 rounded-lg bg-surface-raised px-4 text-sm text-ink">
            Sign out
          </button>
        ) : (
          // Not a hard block: they're safe on the device either way. It's so
          // signing out doesn't look like it threw them away.
          <div role="alert" className="space-y-2">
            <p className="text-sm">
              {unsyncedAtSignOut === 1 ? "1 capture hasn't" : `${unsyncedAtSignOut} captures haven't`} synced
              yet. Signing out keeps {unsyncedAtSignOut === 1 ? "it" : "them"} on this device until you sign
              back in.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => void signOut({ redirectUrl: "/sign-in" })}
                className="min-h-11 rounded-lg bg-surface-raised px-4 text-sm text-ink"
              >
                Sign out
              </button>
              <button
                onClick={() => setUnsyncedAtSignOut(null)}
                className="min-h-11 rounded-lg px-4 text-sm text-muted hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      <AppearanceSettings />

      <StuckCaptures />

      <SendConnections />

      {/* The same breakdown lc_get_stats returns. Plain counts, no charts, no
          streaks, no framing about being behind — the README rules those out,
          and the point here is parity with the tool, not a dashboard. */}
      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium text-muted">Your captures</h2>
        {stats === undefined ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {(
                [
                  [STATUS_LABELS.untriaged, stats.untriaged],
                  [STATUS_LABELS.kept, stats.kept],
                  [STATUS_LABELS.promoted, stats.promoted],
                  [STATUS_LABELS.discarded, stats.discarded],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-muted">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {stats.capped && (
              <p className="mt-2 text-xs text-muted">
                Counts stop at 500 per status, so any 500 above means 500 or more.
              </p>
            )}
          </>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium text-muted">Recording</h2>
        <p className="mb-3 text-sm text-muted">
          Phones that support it vibrate once when recording starts and twice when it&rsquo;s saved, and the
          screen stays on while you record.
        </p>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={tonesEnabled}
            onChange={(e) => setTonesEnabled(e.target.checked)}
            className="h-5 w-5 accent-copper"
          />
          Also play a short sound when recording starts and stops (this device only)
        </label>
      </section>

      {/* Explained up front, so "Audio was cleared" on an old card isn't the
          first you hear of it. */}
      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium text-muted">What happens to your captures</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Everything waiting in Sort stays, audio included, until you sort it.</li>
          <li>Once sorted, a voice memo&rsquo;s audio is kept for 30 days. The transcript stays.</li>
          <li>Deleted captures can be restored from Kept › Deleted for 30 days, then they&rsquo;re removed for good.</li>
        </ul>
      </section>

      <ExportCaptures />

      {pushEnabled !== null && (
        <section className="mb-8">
          <h2 className="mb-2 text-sm font-medium text-muted">Reminders</h2>
          <p className="mb-3 text-sm text-muted">
            A notification when thoughts are waiting in Sort, at a time you pick. It says how many and
            quotes the oldest one, and if Sort is empty it stays quiet. The time is per device.
          </p>
          <button
            onClick={handleTogglePush}
            disabled={pushBusy}
            className="rounded-lg bg-surface-raised min-h-11 px-4 text-sm text-ink disabled:opacity-30"
          >
            {pushEnabled ? "Turn off reminders" : "Turn on reminders"}
          </button>
          {pushEnabled && pushEndpoint && <ReminderSettings endpoint={pushEndpoint} />}
          {pushError && (
            <p role="status" aria-live="polite" className="mt-2 text-sm text-alert">
              {pushError}
            </p>
          )}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-medium text-muted">MCP connection</h2>
        <p className="mb-3 text-sm text-muted">
          Use this URL to connect your own MCP client (e.g. Claude Code) to your Loose Change entries. Each
          person gets their own — nobody else can use yours without this exact link.
        </p>
        {mcpUrl ? (
          <div className="space-y-2">
            <div className="break-all rounded-lg border border-surface-raised p-3 text-xs">{mcpUrl}</div>
            <div className="flex gap-2">
              <button
                onClick={handleCopy}
                className="rounded-lg bg-copper min-h-11 px-4 text-sm font-medium text-on-copper"
              >
                {copyState === "copied" ? "Copied ✓" : "Copy"}
              </button>
              {/* The one action here that can't be undone: every configured
                  MCP client stops working the moment the old token dies. Worth
                  a confirm, unlike Copy or Sign out (which you can just do
                  again). */}
              {confirmingRegenerate ? (
                <>
                  <button
                    onClick={handleRegenerate}
                    className="rounded-lg border border-alert min-h-11 px-4 text-sm text-alert"
                  >
                    Yes, regenerate
                  </button>
                  <button
                    onClick={() => setConfirmingRegenerate(false)}
                    className="rounded-lg min-h-11 px-4 text-sm text-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmingRegenerate(true)}
                  className="rounded-lg bg-surface-raised min-h-11 px-4 text-sm text-ink"
                >
                  Regenerate
                </button>
              )}
            </div>
            {confirmingRegenerate && (
              <p className="text-sm text-muted">
                This replaces your URL. Any MCP client using the old one stops working until you paste
                the new URL in.
              </p>
            )}
            {/* A button isn't a live region — announce from a sibling so a
                screen reader hears the outcome, not a relabelled control. */}
            <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted">
              {copyState === "copied" && "Copied to clipboard."}
              {copyState === "failed" && "Couldn't copy — select the URL above and copy it manually."}
              {tokenError}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">{tokenError ?? "Loading…"}</p>
        )}
      </section>
    </main>
  );
}
