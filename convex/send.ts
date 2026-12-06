import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requireUserId } from "./authHelpers";
import {
  SEND_APP_LABELS,
  KINDLING_KINDS,
  buildToolCall,
  isAlreadyKindled,
  parseCreated,
  readRpcBody,
  validateConnectionUrl,
  type SendApp,
} from "./sendTargets";

const sendAppValidator = v.union(v.literal("kindling"), v.literal("controlledchaos"), v.literal("kenning"));
const kindValidator = v.union(...KINDLING_KINDS.map((k) => v.literal(k)));

// Long enough for a cold Worker plus a database write; short enough that the
// sheet doesn't sit spinning with no answer.
const SEND_TIMEOUT_MS = 20_000;

// ── Connections (Settings) ─────────────────────────────────────────────────

/** Which apps are connected. Never returns the URLs: they carry write tokens. */
export const connectionStatus = query({
  args: {},
  handler: async (ctx): Promise<Record<SendApp, boolean>> => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("connections")
      .withIndex("by_user_app", (q) => q.eq("userId", userId))
      .collect();
    const connected = new Set(rows.map((r) => r.app));
    return { kindling: connected.has("kindling"), controlledchaos: connected.has("controlledchaos"), kenning: connected.has("kenning") };
  },
});

export const setConnection = mutation({
  args: { app: sendAppValidator, url: v.string() },
  handler: async (ctx, { app, url }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const userId = await requireUserId(ctx);
    const checked = validateConnectionUrl(app, url);
    if (!checked.ok) return checked;
    const existing = await ctx.db
      .query("connections")
      .withIndex("by_user_app", (q) => q.eq("userId", userId).eq("app", app))
      .unique();
    if (existing) await ctx.db.patch(existing._id, { url: checked.url });
    else await ctx.db.insert("connections", { userId, app, url: checked.url, createdAt: Date.now() });
    return { ok: true };
  },
});

export const removeConnection = mutation({
  args: { app: sendAppValidator },
  handler: async (ctx, { app }) => {
    const userId = await requireUserId(ctx);
    const existing = await ctx.db
      .query("connections")
      .withIndex("by_user_app", (q) => q.eq("userId", userId).eq("app", app))
      .unique();
    if (existing) await ctx.db.delete(existing._id);
  },
});

// ── Send ───────────────────────────────────────────────────────────────────

export const getSendContext = internalQuery({
  args: { userId: v.string(), entryId: v.id("entries"), app: sendAppValidator },
  handler: async (ctx, { userId, entryId, app }) => {
    const entry = await ctx.db.get(entryId);
    if (!entry || entry.userId !== userId) return { error: "That capture couldn't be found." as const };
    const connection = await ctx.db
      .query("connections")
      .withIndex("by_user_app", (q) => q.eq("userId", userId).eq("app", app))
      .unique();
    return { entryStatus: entry.status, url: connection?.url ?? null };
  },
});

export const recordSend = internalMutation({
  args: {
    userId: v.string(),
    entryId: v.id("entries"),
    app: sendAppValidator,
    ref: v.union(v.string(), v.null()),
    url: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { userId, entryId, app, ref, url }) => {
    const entry = await ctx.db.get(entryId);
    if (!entry || entry.userId !== userId) throw new Error("Entry not found");
    // The transcript is left exactly as captured: the edited version only
    // exists in the other app.
    await ctx.db.patch(entryId, {
      status: "promoted",
      promotedTo: app,
      promotedRef: ref ?? undefined,
      promotedUrl: url ?? undefined,
      triagedAt: Date.now(),
    });
  },
});

export type SendResult =
  | { ok: true; label: string; url: string | null; alreadyThere: boolean }
  | { ok: false; error: string; needsConnection?: boolean };

/**
 * Writes the (edited) capture into the other app, and only then marks the
 * card sent. Failures come back as values, not throws, so the sheet can show
 * exactly what went wrong: Convex redacts thrown messages in production.
 */
export const sendEntry = action({
  args: {
    entryId: v.id("entries"),
    destination: sendAppValidator,
    text: v.string(),
    title: v.optional(v.string()),
    note: v.optional(v.string()),
    targetDate: v.optional(v.string()),
    kind: v.optional(kindValidator),
  },
  handler: async (ctx, args): Promise<SendResult> => {
    const userId = await requireUserId(ctx);
    const label = SEND_APP_LABELS[args.destination];

    const context = await ctx.runQuery(internal.send.getSendContext, {
      userId,
      entryId: args.entryId,
      app: args.destination,
    });
    if ("error" in context) return { ok: false, error: context.error ?? "That capture couldn't be found." };
    if (context.entryStatus === "promoted") return { ok: false, error: "This one has already been sent." };
    if (!context.url) {
      return { ok: false, needsConnection: true, error: `${label} isn't connected yet. Add its connector URL in Settings.` };
    }

    const built = buildToolCall({ ...args, entryId: args.entryId });
    if (!built.ok) return built;

    const reply = await callTool(context.url, built.call.tool, built.call.args, label);
    if (!reply.ok) return reply;

    const created = parseCreated(args.destination, reply.text, context.url);
    // A write that went through but whose id couldn't be read is still a
    // send: leaving the card in Sort would invite a second, duplicate send.
    await ctx.runMutation(internal.send.recordSend, {
      userId,
      entryId: args.entryId,
      app: args.destination,
      ref: created.ref,
      url: created.url,
    });
    return {
      ok: true,
      label,
      url: created.url,
      alreadyThere: args.destination === "kindling" && isAlreadyKindled(reply.text),
    };
  },
});

async function callTool(
  url: string,
  tool: string,
  args: Record<string, unknown>,
  label: string,
): Promise<{ ok: true; text: string } | { ok: false; error: string; needsConnection?: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // Streamable-HTTP servers (ControlledChaos) refuse a client that
        // doesn't accept both.
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      signal: controller.signal,
    });
  } catch (err) {
    console.error(`Send to ${label} failed to connect:`, err);
    return {
      ok: false,
      error: controller.signal.aborted
        ? `${label} didn't answer in time. It may still be waking up, so try again.`
        : `Couldn't reach ${label}. Check your connection and try again.`,
    };
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return {
      ok: false,
      needsConnection: true,
      error: `${label} didn't accept the connector URL. Check it in Settings: it may have been regenerated.`,
    };
  }
  const body = await response.text();
  if (!response.ok) {
    console.error(`Send to ${label} returned ${response.status}:`, body.slice(0, 500));
    return { ok: false, error: `${label} had a problem saving it (error ${response.status}). Try again.` };
  }

  let message: { error?: { message?: string }; result?: { isError?: boolean; content?: { type: string; text?: string }[] } };
  try {
    message = readRpcBody(response.headers.get("content-type"), body) as typeof message;
  } catch (err) {
    console.error(`Send to ${label}: unreadable reply`, err, body.slice(0, 500));
    return { ok: false, error: `${label} sent back something Loose Change couldn't read. Try again.` };
  }
  if (message?.error) {
    return { ok: false, error: `${label} refused it: ${message.error.message ?? "unknown error"}` };
  }
  const text = (message?.result?.content ?? [])
    .filter((c) => c.type === "text" && c.text)
    .map((c) => c.text)
    .join("\n");
  if (message?.result?.isError) {
    return { ok: false, error: `${label} refused it: ${text || "unknown error"}` };
  }
  return { ok: true, text };
}

