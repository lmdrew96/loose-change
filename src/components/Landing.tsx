import Link from "next/link";
import { MicIcon, LayersIcon, ArchiveIcon } from "@/components/icons";

const STEPS = [
  {
    Icon: MicIcon,
    title: "Catch",
    body: "Tap, talk, tap. Or type, if talking isn't an option. AssemblyAI transcribes voice memos, and capture works with no signal. It syncs once you're back.",
  },
  {
    Icon: LayersIcon,
    title: "Sort",
    body: "Everything lands here and waits. Unsorted thoughts never expire, and there's no “you're behind” counter glaring at you. When you've got the brain for it, keep, send or delete from the list, or go one card at a time. Untimed. No streaks.",
  },
  {
    Icon: ArchiveIcon,
    title: "Kept",
    body: "Keep what matters and it's searchable forever. Optional reminders tell you when thoughts are waiting to be sorted. Delete comes with a 30-day undo.",
  },
] as const;

/**
 * What a signed-out visitor sees at "/". Signed in, "/" is Record — this never
 * mounts alongside it, and nothing here touches Convex or the offline queue.
 */
export function Landing() {
  return (
    <main className="flex flex-1 flex-col items-center bg-page px-4 py-12 text-ink">
      <div className="flex w-full max-w-lg flex-col gap-12">
        <section className="flex flex-col items-center gap-4 text-center">
          <h1 className="font-heading text-5xl text-copper-bright">Loose Change</h1>
          <p className="text-xl font-semibold">Catch the thought now. Decide what it is later.</p>
          <p className="text-muted">
            For the stray thoughts that show up while you&rsquo;re driving, falling asleep, or in the middle of
            literally anything else. One tap and it&rsquo;s saved. No tags, no titles, no deciding anything
            mid-thought.
          </p>
          <div className="mt-2 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/sign-up"
              className="flex min-h-11 items-center justify-center rounded-lg bg-copper px-6 font-semibold text-on-copper hover:bg-copper-bright"
            >
              Sign up
            </Link>
            <Link
              href="/sign-in"
              className="flex min-h-11 items-center justify-center rounded-lg border border-surface-raised px-6 text-muted hover:text-copper-bright"
            >
              Sign in
            </Link>
          </div>
        </section>

        <section aria-labelledby="how-it-works" className="flex flex-col gap-4">
          <h2 id="how-it-works" className="font-heading text-2xl text-copper-bright">
            How it works
          </h2>
          <ol className="flex flex-col gap-3">
            {STEPS.map(({ Icon, title, body }, i) => (
              <li key={title} className="flex gap-4 rounded-lg border border-surface-raised p-4">
                <span className="mt-0.5 shrink-0 text-copper-bright">
                  <Icon size={22} />
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">
                    {i + 1}. {title}
                  </h3>
                  <p className="text-sm text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="mcp" className="flex flex-col gap-2">
          <h2 id="mcp" className="font-heading text-2xl text-copper-bright">
            Claude can work the inbox too
          </h2>
          <p className="text-muted">
            Loose Change has its own MCP server. Connect it and Claude can read, search and triage your captures,
            or drop a new one in straight from a chat. (Handy for the thoughts that show up mid-conversation.)
          </p>
        </section>

        <footer className="text-center text-sm text-muted">
          Built by{" "}
          <a href="https://adhdesigns.dev" className="underline hover:text-copper-bright">
            ADHDesigns
          </a>
          . Apps built with chaos, designed with purpose.
        </footer>
      </div>
    </main>
  );
}
