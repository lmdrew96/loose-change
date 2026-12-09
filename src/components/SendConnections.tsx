"use client";

import { useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useRunAction } from "@/components/Toast";
import { SEND_DESTINATIONS, type SendDestination } from "@/lib/labels";

// Where each app's connector link comes from. They're the same token-in-URL
// links those apps give Claude, so nothing new has to be set up on their side.
const WHERE_TO_FIND: Record<SendDestination, string> = {
  kindling: "Kindling's MCP link: https://kindling.adhdesigns.dev/<token>/mcp",
  kenning: "Kenning's MCP link: https://ken.adhdesigns.dev/<token>/mcp",
};

/**
 * The apps Send can write to. The URLs are stored server-side only and never
 * shown again (each one can write to that app), so a connected row just says
 * so and offers Replace or Disconnect.
 */
export function SendConnections() {
  const { isAuthenticated } = useConvexAuth();
  const status = useQuery(api.send.connectionStatus, isAuthenticated ? {} : "skip");

  return (
    <section id="connections" className="mb-8 scroll-mt-6">
      <h2 className="mb-2 text-sm font-medium text-muted">Send to other apps</h2>
      <p className="mb-3 text-sm text-muted">
        Send… in Sort writes straight into these apps. Paste each app&rsquo;s connector link once (the same link
        you gave Claude).
      </p>
      <ul className="space-y-3">
        {SEND_DESTINATIONS.map((d) => (
          <ConnectionRow key={d.id} app={d.id} label={d.label} connected={status?.[d.id]} />
        ))}
      </ul>
    </section>
  );
}

function ConnectionRow({ app, label, connected }: { app: SendDestination; label: string; connected: boolean | undefined }) {
  const setConnection = useMutation(api.send.setConnection);
  const removeConnection = useMutation(api.send.removeConnection);
  const runAction = useRunAction();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await setConnection({ app, url });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUrl("");
      setEditing(false);
    } catch (err) {
      console.error(`Couldn't save the ${label} connection:`, err);
      setError("Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const showForm = editing || connected === false;

  return (
    <li className="rounded-lg border border-surface-raised p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted">
          {connected === undefined ? "" : connected ? "Connected" : "Not connected"}
        </span>
      </div>

      {connected && !editing && (
        <div className="mt-1 flex gap-2">
          <button onClick={() => setEditing(true)} className="min-h-11 px-2 text-sm text-copper-bright underline">
            Replace link
          </button>
          <button
            onClick={() =>
              void runAction(`Couldn't disconnect ${label}. Try again.`, () => removeConnection({ app }))
            }
            className="min-h-11 px-2 text-sm text-muted underline hover:text-ink"
          >
            Disconnect
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="mt-2"
        >
          <label className="block">
            <span className="sr-only">{label} connector link</span>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
              autoComplete="off"
              spellCheck={false}
              className="min-h-11 w-full rounded-lg border border-surface-raised bg-transparent px-3 text-base text-ink outline-none placeholder:text-muted focus:border-patina"
            />
          </label>
          <p className="mt-1 text-xs text-muted">{WHERE_TO_FIND[app]}</p>
          <div className="mt-2 flex gap-2">
            <button
              type="submit"
              disabled={saving || url.trim() === ""}
              className="min-h-11 rounded-lg bg-copper px-4 text-sm font-medium text-on-copper disabled:opacity-30"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            {connected && (
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setUrl("");
                  setError(null);
                }}
                className="min-h-11 rounded-lg px-4 text-sm text-muted hover:text-ink"
              >
                Cancel
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-1 text-sm text-alert">
              {error}
            </p>
          )}
        </form>
      )}
    </li>
  );
}
