// What Send writes to each app, and how to read back what it created. Pure (no
// Convex imports) so the mapping and the parsing are testable on their own.
//
// Every app is reached through its own MCP endpoint — the token-in-URL
// connector it already gives Claude — with a single JSON-RPC tools/call. Each
// argument mapped here is one that app's tool actually accepts:
//   Kindling        kindle            title*, kind*, content*, from_loose_change
//   ControlledChaos cc_create_task    title*, description (≤2000), target_date
//   Kenning         kenning_add       fact*, title

export const SEND_APPS = ["kindling", "controlledchaos", "kenning"] as const;
export type SendApp = (typeof SEND_APPS)[number];

export const SEND_APP_LABELS: Record<SendApp, string> = {
  kindling: "Kindling",
  controlledchaos: "ControlledChaos",
  kenning: "Kenning",
};

// Kindling requires a kind on every spark; "other" is its catch-all.
export const KINDLING_KINDS = ["story", "app-feature", "research", "reading", "essay", "other"] as const;
export type KindlingKind = (typeof KINDLING_KINDS)[number];

export type SendInput = {
  destination: SendApp;
  entryId: string;
  text: string;
  title?: string;
  note?: string;
  // ISO 8601 UTC. ControlledChaos only, and required there.
  targetDate?: string;
  // Kindling only.
  kind?: KindlingKind;
};

const CC_DESCRIPTION_MAX = 2000;
const TITLE_MAX = 80;

/** The first line of the text, trimmed to a heading's length. */
export const deriveTitle = (text: string): string => {
  const firstLine = text.trim().split("\n")[0].trim();
  return firstLine.length > TITLE_MAX ? `${firstLine.slice(0, TITLE_MAX - 1).trimEnd()}…` : firstLine;
};

// The note rides along with the text rather than in a field of its own: none
// of the three apps has a "context" field, and inventing a home for it (say
// Kenning's "why", which is meant to be in Nae's voice about why it grabbed
// her) would put words where they don't belong.
const withNote = (text: string, note?: string): string =>
  note?.trim() ? `${text.trim()}\n\nNote: ${note.trim()}` : text.trim();

export type ToolCall = { tool: string; args: Record<string, unknown> };

export function buildToolCall(input: SendInput): { ok: true; call: ToolCall } | { ok: false; error: string } {
  const text = input.text.trim();
  if (!text) return { ok: false, error: "There's nothing to send. Add some text first." };
  const title = input.title?.trim() || deriveTitle(text);

  switch (input.destination) {
    case "kindling":
      return {
        ok: true,
        call: {
          tool: "kindle",
          args: {
            title,
            kind: input.kind ?? "other",
            content: withNote(text, input.note),
            from_loose_change: input.entryId,
          },
        },
      };
    case "controlledchaos": {
      if (!input.targetDate) return { ok: false, error: "Pick a soft date for ControlledChaos first." };
      const description = withNote(text, input.note);
      if (description.length > CC_DESCRIPTION_MAX) {
        return {
          ok: false,
          error: `ControlledChaos takes up to ${CC_DESCRIPTION_MAX} characters of text and note together. This is ${description.length}.`,
        };
      }
      return {
        ok: true,
        call: { tool: "cc_create_task", args: { title, description, target_date: input.targetDate } },
      };
    }
    case "kenning":
      return {
        ok: true,
        call: {
          tool: "kenning_add",
          // A title alone makes a stub, which is right: source and why are
          // Nae's to fill in, in Kenning.
          args: { fact: withNote(text, input.note), ...(input.title?.trim() ? { title: input.title.trim() } : {}) },
        },
      };
  }
}

const APP_HOMES: Record<SendApp, string> = {
  kindling: "https://kindling.adhdesigns.dev",
  controlledchaos: "https://controlledchaos.adhdesigns.dev",
  kenning: "",
};

/**
 * Reads the created item's id (and a link, where the app gives one) out of
 * the tool's reply text. The replies are prose meant for Claude, so this
 * matches the exact shapes each app prints:
 *   Kindling         "Kindled: [<id>] …" or "Already kindled — [<id>] …"
 *   ControlledChaos  "ID: `<uuid>`"
 *   Kenning          "**#<id>** … · https://…/entry/<id>"
 */
export function parseCreated(app: SendApp, reply: string, connectionUrl: string): { ref: string | null; url: string | null } {
  if (app === "kindling") {
    const id = reply.match(/\[([^\]\s]+)\]/)?.[1] ?? null;
    return { ref: id, url: APP_HOMES.kindling };
  }
  if (app === "controlledchaos") {
    const id = reply.match(/ID: `([^`]+)`/)?.[1] ?? null;
    return { ref: id, url: `${APP_HOMES.controlledchaos}/tasks` };
  }
  const id = reply.match(/\*\*#(\d+)\*\*/)?.[1] ?? null;
  const link = reply.match(/https?:\/\/\S+\/entry\/\d+/)?.[0] ?? null;
  let origin: string | null = null;
  try {
    origin = new URL(connectionUrl).origin;
  } catch {
    origin = null;
  }
  return { ref: id, url: link ?? (id && origin ? `${origin}/entry/${id}` : origin) };
}

/** True when Kindling refused because the same spark already exists. */
export const isAlreadyKindled = (reply: string): boolean => reply.startsWith("Already kindled");

/**
 * A connector URL must be https and point at that app, so a typo can't send
 * your captures (with a write token) somewhere else. Kenning runs on a
 * workers.dev host, so it's matched by its leading label.
 */
export function validateConnectionUrl(app: SendApp, raw: string): { ok: true; url: string } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "That isn't a full URL. Paste the whole connector link, starting with https://." };
  }
  if (url.protocol !== "https:") return { ok: false, error: "The connector URL has to start with https://." };
  const host = url.hostname;
  const hostOk =
    app === "kindling"
      ? host === "kindling.adhdesigns.dev"
      : app === "controlledchaos"
        ? host === "cc-mcp.adhdesigns.dev"
        : host.startsWith("kenning.");
  if (!hostOk) {
    const expected =
      app === "kindling" ? "kindling.adhdesigns.dev" : app === "controlledchaos" ? "cc-mcp.adhdesigns.dev" : "a kenning.… address";
    return { ok: false, error: `That doesn't look like a ${SEND_APP_LABELS[app]} connector. It should be on ${expected}.` };
  }
  if (url.pathname === "/" || url.pathname === "") {
    return { ok: false, error: "That's the app's address, not its connector. The connector link has a long token in its path." };
  }
  return { ok: true, url: url.toString() };
}

/** Pulls the JSON-RPC message out of a reply that may be plain JSON or SSE. */
export function readRpcBody(contentType: string | null, body: string): unknown {
  if (contentType?.includes("text/event-stream")) {
    const data = body
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    return data.length ? JSON.parse(data[data.length - 1]) : null;
  }
  return JSON.parse(body);
}
