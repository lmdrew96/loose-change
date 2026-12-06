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
  controlledchaos: "A ControlledChaos connector link from `pnpm mint-url` (https://cc-mcp.adhdesigns.dev/<token>)",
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
      <h2 className="mb-2 text-sm font-medium text-beaver">Send to other apps</h2>
      <p className="mb-3 text-sm text-beaver">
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
    <li className="rounded-lg border border-olive p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-beaver">
          {connected === undefined ? "" : connected ? "Connected" : "Not connected"}
        </span>
      </div>

      {connected && !editing && (
        <div className="mt-1 flex gap-2">
          <button onClick={() => setEditing(true)} className="min-h-11 px-2 text-sm text-gold underline">
            Replace link
          </button>
          <button
            onClick={() =>
              void runAction(`Couldn't disconnect ${label}. Try again.`, () => removeConnection({ app }))
            }
            className="min-h-11 px-2 text-sm text-beaver underline hover:text-neutral-100"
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
              className="min-h-11 w-full rounded-lg border border-olive bg-transparent px-3 text-base text-neutral-100 outline-none placeholder:text-beaver focus:border-gold"
            />
          </label>
          <p className="mt-1 text-xs text-beaver">{WHERE_TO_FIND[app]}</p>
          <div className="mt-2 flex gap-2">
            <button
              type="submit"
              disabled={saving || url.trim() === ""}
              className="min-h-11 rounded-lg bg-gold px-4 text-sm font-medium text-jungle disabled:opacity-30"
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
                className="min-h-11 rounded-lg px-4 text-sm text-beaver hover:text-neutral-100"
              >
                Cancel
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-1 text-sm text-engineering">
              {error}
            </p>
          )}
        </form>
      )}
    </li>
  );
}
