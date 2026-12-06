import type { Doc } from "../../convex/_generated/dataModel";

export type EntryStatus = Doc<"entries">["status"];
export type Destination = NonNullable<Doc<"entries">["promotedTo"]>;

/**
 * The one name for each status, used on every screen. The raw values leaked
 * into the UI ("· promoted", "· untriaged") while the tabs said "Sent on" and
 * "Inbox", so the same thing had three names depending on where you looked.
 */
export const STATUS_LABELS: Record<EntryStatus, string> = {
  untriaged: "To sort",
  kept: "Kept",
  promoted: "Sent on",
  discarded: "Deleted",
};

// Every destination an entry can carry. The last three are only reachable
// through lc_mark_promoted now, but entries already sent there still need a
// name.
const DESTINATION_LABELS: Record<Destination, string> = {
  kindling: "Kindling",
  controlledchaos: "ControlledChaos",
  kenning: "Kenning",
  threadnotes: "ThreadNotes",
  tangle: "Tangle",
  chaospatch: "ChaosPatch",
};

// The apps the in-app Send writes to for real (convex/sendTargets.ts).
export type SendDestination = "kindling" | "kenning";
export const SEND_DESTINATIONS: readonly { id: SendDestination; label: string }[] = [
  { id: "kindling", label: "Kindling" },
  { id: "kenning", label: "Kenning" },
];

/** A stored "Might go to" that Send still offers, or null (older rows may say ControlledChaos). */
export const asSendDestination = (value: string | undefined | null): SendDestination | null =>
  SEND_DESTINATIONS.find((d) => d.id === value)?.id ?? null;

// Kindling's own names for its kinds ("app-feature" is "Development" there).
export type KindlingKind = "story" | "app-feature" | "research" | "reading" | "essay" | "other";
export const KINDLING_KIND_OPTIONS: readonly { id: KindlingKind; label: string }[] = [
  { id: "other", label: "Other" },
  { id: "app-feature", label: "Development" },
  { id: "story", label: "Story" },
  { id: "essay", label: "Essay" },
  { id: "research", label: "Research" },
  { id: "reading", label: "Reading" },
];

export const destinationLabel = (id: Destination): string => DESTINATION_LABELS[id] ?? id;
