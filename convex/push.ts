"use node";

import webpush from "web-push";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { isReminderDue, resolveSchedule } from "./reminderSchedule";

// Runs hourly. Sends to each device whose own schedule, in its own timezone,
// says now: one push saying how much is waiting in Sort, quoting the oldest
// capture there. Nothing is sent when Sort is empty. (Until v0.21.0 this
// resurfaced a random kept entry instead.)
export const sendReminders = internalAction({
  args: {},
  handler: async (ctx) => {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT;
    if (!publicKey || !privateKey || !subject) {
      console.error("VAPID keys not configured; skipping reminder push");
      return;
    }
    webpush.setVapidDetails(subject, publicKey, privateKey);

    const subscriptions = await ctx.runQuery(internal.pushData.listSubscriptions, {});

    const now = Date.now();

    for (const sub of subscriptions) {
      let due: boolean;
      try {
        due = isReminderDue(resolveSchedule(sub), sub.lastSentAt, now);
      } catch (err) {
        // A timezone this runtime doesn't recognise. Skip rather than stop
        // everyone else's reminders.
        console.error("Bad reminder schedule for subscription", sub._id, err);
        continue;
      }
      if (!due) continue;

      const waiting = await ctx.runQuery(internal.pushData.getSortReminder, { userId: sub.userId });
      if (!waiting) continue;

      const claimed = await ctx.runMutation(internal.pushData.claimReminder, {
        id: sub._id,
        expectedLastSentAt: sub.lastSentAt,
        sentAt: now,
      });
      if (!claimed) continue;

      const payload = JSON.stringify({
        title: "Loose Change",
        body: reminderBody(waiting.count, waiting.capped, waiting.oldest),
        url: "/sort",
      });

      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        );
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await ctx.runMutation(internal.pushData.deleteSubscriptionById, { id: sub._id });
        } else {
          console.error("Push send failed for subscription", sub._id, err);
          await ctx.runMutation(internal.pushData.releaseReminder, {
            id: sub._id,
            claimedAt: now,
            previousLastSentAt: sub.lastSentAt,
          });
        }
      }
    }
  },
});

const SNIPPET_MAX = 100;

// Plain and countable: how many, plus enough of one capture to jog memory.
// A voice memo still transcribing has no text yet, so it isn't quoted.
function reminderBody(count: number, capped: boolean, oldest: string | null): string {
  const howMany = capped ? `${count}+ thoughts are` : count === 1 ? "1 thought is" : `${count} thoughts are`;
  if (!oldest) return `${howMany} waiting in Sort.`;
  const line = oldest.replace(/\s+/g, " ").trim();
  const snippet = line.length > SNIPPET_MAX ? `${line.slice(0, SNIPPET_MAX - 1).trimEnd()}…` : line;
  return count === 1 ? `${howMany} waiting in Sort: “${snippet}”` : `${howMany} waiting in Sort. Oldest: “${snippet}”`;
}
