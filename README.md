# Loose Change

Frictionless voice/text capture for stray thoughts that hit while driving, falling asleep, or otherwise mid-task — the ones that aren't ControlledChaos tasks and aren't Kindling-worthy sparks. Talk or type, release, triage later in batches.

## Tech Stack

- **Framework**: Next.js (PWA)
- **Backend**: Convex
- **Auth**: Clerk
- **Language**: TypeScript
- **Transcription**: AssemblyAI
- **Deployment**: Cloudflare Workers via OpenNext (moving from Vercel; see Deploying)

## Core Principle

Capture must never require a decision. No tagging, no titling, no categorizing at the moment of capture — that's what makes it usable while driving or half-asleep. All triage happens later, untimed, in a separate flow.

## Screens

### 0. Landing (signed out)

`/` is public. Signed out, it shows a one-page explainer (what it is, how capture → inbox → triage → keep/discard works, the MCP server) with Sign up / Sign in. Signed in, `/` is Record, unchanged. A signed-out share or shortcut link (`/?share_text=…`, `/?mode=text`) still goes through sign-in, so the capture isn't lost. The proxy tags the landing response with `x-loose-change-landing` so the service worker never caches it as the offline shell.

### 1. Record (landing screen)

One primary action: a large central record button.

- **Voice mode**: tap to start, tap to stop (no press-and-hold — needs to work one-handed while driving). Audio saves to local storage first, then background-syncs to Convex once connected. Never blocks on network. Instant "Saved ✓" feedback, returns to record button.
- **Eyes-off**: while recording, the screen is kept awake (Wake Lock API). Where the phone supports it, it vibrates once on start and twice when the memo is saved (not on cancel). An optional start/stop sound is off by default (Settings → Recording, per device). iOS Safari has no vibration.
- **Offline**: the service worker caches the Record shell after the first signed-in visit, so opening the installed app with no signal lands on Record and capture works. Inbox / Triage / Kept / Search need the network and fall back to `/offline`.
- **Sync status**: "N pending sync" counts captures waiting to upload. A capture that fails 5 sync passes is shown separately as "couldn't sync" and links to Settings, where you can hear/read it, see the last error, retry, or discard it. It never gets dropped automatically.
- **Per account**: each queued capture remembers which account it was made under and only syncs into that account, so two accounts on one device never mix. Signing out with captures still waiting warns first; they stay on the device until that account signs back in. Captures queued before this existed go to whichever account syncs first.
- **Text mode**: small keyboard icon in a corner (secondary, doesn't compete with the record button). Swaps to a minimal text input — auto-focused cursor, single Save action, no formatting toolbar. Loose Change is dark-only by design app-wide (no light theme or toggle), which suits typing in bed as well as anywhere else.
- **Share to Loose Change** (Android / desktop Chrome, installed app only): sharing a link or text from another app saves it straight to the Inbox as a text capture — same offline queue, "Saved ✓", then Record. The manifest's `share_target` points at `/` rather than a separate route, because Record's shell is the one the service worker keeps for offline starts. Signed out, sign-in carries the shared text through and saves it afterwards.
- **Home-screen shortcuts** (long-press the icon; Android / desktop only): **Record**, and **Type a thought** (`/?mode=text`), which opens straight into text mode. iOS supports neither shortcuts nor share targets for web apps.
- Both modes write to the same entry schema, differentiated by `captureMode: "voice" | "text" | "chat"`.

### Navigation

Every screen except Record has the same bar along the bottom: Record · Inbox · Triage · Archive · Search · Settings, icons with text labels, the current screen marked with a bar and a bold label. Record keeps its one primary action and its Inbox link instead.

### 2. Inbox

- A full-width **Triage N** button at the top whenever there's anything to triage.
- Reverse-chronological, **paginated — not infinite scroll**.
- Each card: transcript preview, timestamp, small icon for capture mode (mic / keyboard / chat-bubble).
- Untriaged count shown as a plain number. No red badges, no streaks, no "you're behind" framing.

### 3. Archive (`/kept`)

Reverse-chronological, paginated, filtered by status: **Kept**, **Sent on** (promoted), **Discarded**. Every card expands in place to show the full transcript and — for voice entries whose audio hasn't aged out — a player. Discarded entries can be restored here for as long as their 30-day window is open, and each one says how many days it has left.

### 4. Triage (one entry at a time)

Four fixed-position actions, always in the same place:

| Action | Behavior |
|---|---|
| **Keep** | Moves to searchable archive |
| **Discard** | Soft-delete, 30-day undo window (not instant-gone) |
| **Send to Kindling** | Hands off transcript text; Kindling's own MCP does the actual write |
| **Send to CC** | Hands off transcript text; ControlledChaos's own MCP does the actual write |

Every decision shows an **Undo** toast for a few seconds: Keep and Send go back to the Inbox, Discard restores. Kept and sent entries can also be moved back later with **Move to Inbox** in Archive or Search.

Plus **Skip for now** (or `S`), which advances without deciding — a skipped entry stays untriaged and comes back next session. Keyboard: `K` keep, `D` discard, `S` skip.

Untimed. No countdown. No forced review cadence — if you never triage, the inbox just sits there.

## Data Model (Convex)

```
entries {
  _id
  userId
  captureMode: "voice" | "text" | "chat"
  transcript: string | null       // null until transcription completes (voice only)
  originalTranscript?: string      // the captured text, saved on the first hand edit; absent if never edited
  audioStorageId: string | null   // Convex storage ref; null for text/chat entries
  transcriptionStatus: "n/a" | "pending" | "done" | "failed" | "timed_out"
  transcriptionJobId?: string      // AssemblyAI job id; a retry re-polls it instead of resubmitting
  transcriptionRequestedAt?: number // last submit or retry; the stale-transcription sweep measures from here
  status: "untriaged" | "kept" | "discarded" | "promoted"
  promotedTo: "kindling" | "controlledchaos" | "threadnotes" | "tangle" | "chaospatch" | null
  discardedAt: number | null       // when discarded; the 30-day purge measures from here
  discardedFromStatus?: "untriaged" | "kept" | "promoted"  // what undo restores to
  audioDeletedAt: number | null    // set once retention cleanup removes the blob
  triagedAt?: number               // when it left the untriaged pool; audio retention
                                   // measures from here. Absent while untriaged.
  createdAt: number
}
```

## Transcription Pipeline

- Convex action triggers on audio sync completion and submits the audio to AssemblyAI with a `webhook_url` pointing at the Convex HTTP action `/assemblyai-webhook` (see `convex/http.ts`). No polling, so there's no ceiling to time out against.
- AssemblyAI calls back when the job finishes, with the `X-Loose-Change-Webhook-Secret` header set to `ASSEMBLYAI_WEBHOOK_SECRET`. A call without the right secret gets a 401 and writes nothing. The webhook only carries the job id, so a scheduled action fetches the text and sets `transcriptionStatus: "done"`. Only an entry still waiting on that exact job is written.
- Never blocks capture — entry shows "transcribing…" in the inbox until it resolves.
- If the webhook never arrives (wrong secret, delivery outage, a crashed fetch), a sweep every 15 minutes (`sweepStaleTranscriptions`) picks up memos still pending 15 minutes after they were submitted (`transcriptionRequestedAt`). It checks their AssemblyAI job once, landing them on done, failed or `timed_out`. A memo with no recorded job goes straight to `timed_out`. Memos that are just mid-transcription are left alone.
- `timed_out` is retryable: expand the card and **Try transcribing again**, which checks the job already in AssemblyAI's queue once rather than resubmitting. It's what entries from the polling era landed in, what a retry of a still-queued job returns to, and what a webhook becomes if its transcript couldn't be read.
- Transcripts can be corrected by hand once they exist (**Edit transcript** on an expanded card or in Triage). The first edit saves the captured text in `originalTranscript`, so **Revert to original** always works, and a transcription result that arrives later never overwrites a hand edit.
- `failed` (bad key, API error, undecodable audio) has no retry. If a transcript comes back garbled, the audio stays playable alongside it — that's the fallback, not a re-run button.

## Retention

Two scheduled Convex functions, both daily.

**Audio** — once an entry's `status` is `kept`, `discarded`, or `promoted` **and** 30 days have elapsed *since it was triaged* (`triagedAt`, not `createdAt`), delete the audio blob and clear `audioStorageId`; keep the transcript. Untriaged entries retain audio indefinitely. Undoing a discard back to `untriaged` clears `triagedAt`; undoing back to `kept`/`promoted` restarts the 30 days, so an undo never costs you the audio.

**Discarded entries** — 30 days after `discardedAt`, the entry is deleted outright (blob first, then the row). This is what closes the undo window: before it existed, "reversible for 30 days" had no closing edge and discarded memos stayed searchable forever.

## Reminders

Optional push notifications (Settings → Reminders) that resurface a random **kept** idea. They never nag about the inbox. Each device picks **once a week** (day + hour) or **every 3 days** (hour), in its own timezone.

An hourly cron (`convex/crons.ts`) runs `push.sendReminders`, which checks each subscription against `convex/reminderSchedule.ts` in the subscription's local time:
- A reminder is due from its hour for a 3-hour window, so a local hour skipped by DST or a missed run doesn't lose the week.
- `lastSentAt` allows one send per local day (weekly) or one per 3 local days.
- Sends are claimed with a compare-and-set, so overlapping runs can't double-send. A failed push releases the claim so the next run retries.

Subscriptions from before schedules existed have no timezone stored and keep the original Sunday 16:00 UTC until changed. Settings shows that time converted to the device's timezone.

## Export

Settings → **Download all captures** saves every entry as one Markdown file (`loose-change-YYYY-MM-DD.md`): date, capture mode, status, destination, transcript, and the original if it was edited. Audio isn't included, since its links expire. The client pages through `exportEntriesPage` 200 at a time, so a long history never hits Convex's read limit. Where a download doesn't land anywhere obvious (installed iOS apps), a **Share the file instead** link opens the share sheet.

## MCP Tools (`lc_` prefix)

Single-responsibility: `lc_mark_promoted` only logs where an entry went. It does not write into the destination app directly — that happens via that app's own MCP tools, called separately. Destinations: `kindling`, `controlledchaos`, `threadnotes`, `tangle`, `chaospatch`.

Triage's two one-tap handoff buttons stay Kindling and ControlledChaos — the README's four-fixed-actions constraint rules out a button per destination. The other three are recorded via `lc_mark_promoted` from an MCP client.

| Tool | Purpose |
|---|---|
| `lc_list_inbox` | Paginated, untriaged entries, newest first |
| `lc_list_archive` | Paginated triaged entries: `kept` (default), `promoted`, or `discarded` |
| `lc_get_entry` | Full entry: transcript, audio ref, timestamp, capture mode |
| `lc_search` | Full-text search across transcripts, optionally filtered by status |
| `lc_keep` | Mark an entry kept |
| `lc_discard` | Soft-delete (starts the 30-day undo window) |
| `lc_undo_discard` | Restore a discarded entry to the status it was discarded from |
| `lc_return_to_inbox` | Move a kept, sent or discarded entry back to the inbox (the undo for keep/send) |
| `lc_mark_promoted` | Flag an entry as sent elsewhere + record destination |
| `lc_retry_transcription` | Retry a voice memo whose transcription timed out |
| `lc_update_transcript` | Correct a transcript; the original is kept the first time |
| `lc_revert_transcript` | Restore an edited transcript to the original |
| `lc_get_stats` | Untriaged count, keep/discard/promote breakdown — informational only, no gamification |
| `lc_capture_text` | Capture a thought directly from a chat conversation (`captureMode: "chat"`), skipping the app entirely |

### MCP ↔ UI parity

Anything the MCP tools can do is doable in the app, and vice versa. `src/lib/mcp.test.ts` asserts this — each tool declares where it lives in the UI, so adding one without a UI path fails the suite rather than shipping a capability only Claude can reach.

| Tool | Where it is in the app |
|---|---|
| `lc_list_inbox` | Inbox |
| `lc_list_archive` | Archive — Kept / Sent on / Discarded tabs |
| `lc_get_entry` | Tap any card to expand it |
| `lc_search` | Search — query box plus status filter chips |
| `lc_keep` | Triage Keep, `K`, swipe right; Keep from Search |
| `lc_discard` | Triage Discard, `D`, swipe left; trash from Archive and Search |
| `lc_undo_discard` | Triage undo toast; Restore from Archive and Search |
| `lc_return_to_inbox` | Triage Undo after Keep or Send; **Move to Inbox** in Archive and Search |
| `lc_mark_promoted` | Triage destination buttons, plus **More destinations** |
| `lc_retry_transcription` | Expand a timed-out voice memo → Try transcribing again |
| `lc_update_transcript` | Expand a card (or on the Triage card) → **Edit transcript** |
| `lc_revert_transcript` | Edited card → **Revert to original** |
| `lc_get_stats` | Settings → Your captures |
| `lc_capture_text` | Record → text mode |

Six capabilities are deliberately app-only:

- **Voice capture** — binary audio doesn't fit JSON-RPC, and an MCP client has no microphone. `lc_capture_text` is the analogue.
- **MCP token generate / regenerate** — it bootstraps MCP access, so exposing it over MCP would be circular.
- **Push subscribe / unsubscribe** — a per-device browser permission, meaningless from a server-side client.
- **Triage Skip** — moves an ephemeral cursor and persists nothing, so there's no state for a tool to change.
- **Download all captures** — a file for the person's device. MCP clients can already page through the same entries with `lc_list_inbox` and `lc_list_archive`.
- **Stuck capture inspect / discard** — the capture lives only in the device's IndexedDB; it never reached the server, so there's nothing for a tool to see.

## Deploying

A push to `main` deploys the Convex functions and the frontend together. `vercel.json` sets Vercel's build command to:

- **Production builds**: `npx convex deploy --cmd 'pnpm build' --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL`. Convex pushes functions first (typecheck, codegen, schema), then runs `next build` with the production deployment's URL injected. If the Convex push fails, the whole build fails, so a frontend can never ship expecting functions the backend doesn't have.
- **Preview builds**: plain `pnpm build`, no Convex deploy. Previews can't overwrite production functions.

The Vercel variable must be named exactly `CONVEX_DEPLOY_KEY`. Putting the key in `CONVEX_DEPLOYMENT` makes the deploy fail with a 401 (`MissingAccessToken`).

`pnpm build` locally is just `next build` and never deploys anything. Use `npx convex dev` for the dev deployment.

### Cloudflare Workers (replacing Vercel)

The app is built for Workers with `@opennextjs/cloudflare` (`wrangler.jsonc`, `open-next.config.ts`). Workers Builds should run `pnpm cf:ci` as its build command and `npx wrangler deploy` as its deploy command. `cf:ci` does the same job as the Vercel build above: on `main` with a `CONVEX_DEPLOY_KEY` build variable it runs `convex deploy --cmd 'pnpm cf:build'`; on any other branch, or without the key, it only builds. Set the key only when Vercel stops deploying, so the two never race.

`pnpm build` stays plain `next build` so Vercel keeps working until cutover. `pnpm cf:preview` runs the real Worker locally under workerd.

Auth uses `src/middleware.ts` (edge), not Next 16's `proxy.ts`: OpenNext's support for the Node-runtime proxy is experimental. Next prints a deprecation notice for it; that's expected.

Once the git connection exists, deploy only through it. A local `wrangler deploy` overwrites the dashboard's routes and variables.

Convex refuses to deploy if `auth.config.ts` references an env var the target deployment doesn't have, but it does **not** check the others (they're read at runtime). When adding a Convex env var, set it on the production deployment in the Convex dashboard *before* pushing code that reads it.

## Environment Variables

These live in two different places.

### Vercel (Project → Settings → Environment Variables)

| Variable | Description | Required |
|---|---|---|
| `CONVEX_DEPLOY_KEY` | Production deploy key (Convex dashboard → production deployment → Settings → Deploy keys). Scope to **Production only**. | Yes |
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment URL. Injected by `convex deploy` on production builds; still needed for preview builds. | Yes |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk auth | Yes |
| `CLERK_SECRET_KEY` | Clerk auth | Yes |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `/sign-in` and `/sign-up` (embedded pages, not Clerk's hosted portal) | Yes |
| `MCP_SHARED_SECRET` | Authenticates the MCP route to Convex. Must be identical to the Convex value. | Yes |

### Cloudflare (Worker → Settings)

Public values (`NEXT_PUBLIC_*`) are in `wrangler.jsonc` `vars` and mirrored as build-time fallbacks in `next.config.ts`; keep the two in sync.

| Variable | Where | Description |
|---|---|---|
| `CLERK_SECRET_KEY` | Worker secret | Clerk auth (production instance) |
| `MCP_SHARED_SECRET` | Worker secret | Must match the Convex value |
| `CONVEX_DEPLOY_KEY` | Build variable (secret) | Production deploy key; set at cutover (see Deploying) |

### Convex (dashboard → deployment → Settings → Environment Variables)

| Variable | Description | Required |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | Clerk JWT template issuer; read by `auth.config.ts` | Yes |
| `ASSEMBLYAI_API_KEY` | Transcription | Yes |
| `ASSEMBLYAI_WEBHOOK_SECRET` | Any long random string. Authenticates AssemblyAI's webhook calls; without it, new voice memos are marked failed. | Yes |
| `MCP_SHARED_SECRET` | Must match the Vercel value, or every MCP call fails "Invalid MCP secret" | Yes |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web push reminders | Yes |

Locally, `.env.local` holds both sets (see `.env.example`) and `CONVEX_DEPLOYMENT` is written by `npx convex dev`.

## Design Constraints (do not violate)

- No autoplay audio/animation.
- No infinite scroll anywhere.
- No shame mechanics — no streaks, no "you haven't reviewed in N days" nudges.
- No forced categorization at capture time.
- Every destructive action (Discard) is reversible for 30 days.
- One primary action per screen — Record screen especially.

## Build Order

1. Record screen (voice + text)
2. Transcription pipeline
3. Inbox screen
4. Triage flow
5. Audio retention job
6. MCP server (`lc_` tools)
7. Full-text search

Steps 1–4 form a usable end-to-end app; 5–7 layer on top.

## Related ChaosPatch Project

Full patch breakdown with notes lives in ChaosPatch under the `loose-change` project slug.
