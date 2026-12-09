"use client";

import { useSearchParams } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { EntryCard, SkeletonCards } from "@/components/EntryCard";
import { useEntryActions } from "@/components/useEntryActions";
import { STATUS_LABELS, type EntryStatus } from "@/lib/labels";
import { replaceQueryParams } from "@/lib/urlState";

// Mirrors lc_search's `status` parameter, including its optionality — "All"
// is the tool omitting the argument.
const FILTERS: readonly { value: EntryStatus | undefined; label: string }[] = [
  { value: undefined, label: "All" },
  ...(["untriaged", "kept", "promoted", "discarded"] as const).map((value) => ({
    value,
    label: STATUS_LABELS[value],
  })),
];

type StatusFilter = EntryStatus | undefined;

// Asked for explicitly so the "there may be more" note can compare against it.
const SEARCH_LIMIT = 20;

const asStatusFilter = (value: string | null): StatusFilter =>
  FILTERS.find((f) => f.value !== undefined && f.value === value)?.value;

/**
 * Search results inside Kept. The query lives in Kept's search field and in
 * the URL (?q=, ?status=), so leaving and coming Back lands on the same
 * results. Searches everything, Sort included, with the same filter chips
 * lc_search offers.
 */
export function KeptSearch({ query }: { query: string }) {
  const { isAuthenticated } = useConvexAuth();
  const searchParams = useSearchParams();
  const status = asStatusFilter(searchParams.get("status"));

  const results = useQuery(
    api.entries.searchEntries,
    isAuthenticated ? { query, status, limit: SEARCH_LIMIT } : "skip",
  );
  const { keep, discard, restore, returnToInbox } = useEntryActions();

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            aria-pressed={filter.value === status}
            onClick={() => replaceQueryParams({ status: filter.value ?? null })}
            className={`min-h-11 rounded-full px-4 text-sm ${
              filter.value === status ? "border border-patina bg-surface-raised font-bold text-ink" : "border border-transparent text-muted hover:text-copper-bright"
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2">
        {results === undefined && <SkeletonCards />}
        {results?.length === 0 && <p className="text-muted">No matches. Try a word you&rsquo;d have said out loud.</p>}
        {/* Search stops at the limit, so a full page probably isn't all of it. */}
        {results?.length === SEARCH_LIMIT && (
          <p className="text-sm text-muted">
            Showing the {SEARCH_LIMIT} most relevant — refine your search to narrow it.
          </p>
        )}
        {results?.map((entry) => (
          <EntryCard
            key={entry._id}
            entry={entry}
            showStatus
            actions={
              // Every action lc_keep / lc_discard / lc_undo_discard /
              // lc_return_to_inbox can take on an entry of this status, so
              // search isn't a read-only dead end for anything the MCP client
              // could act on.
              <>
                {entry.status === "discarded" ? (
                  <button
                    onClick={() => void restore(entry._id)}
                    className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-copper-bright underline"
                  >
                    Restore
                  </button>
                ) : (
                  <>
                    {entry.status !== "untriaged" && (
                      <button
                        onClick={() => void returnToInbox(entry._id)}
                        className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-copper-bright underline"
                      >
                        Back to Sort
                      </button>
                    )}
                    {entry.status !== "kept" && (
                      <button
                        onClick={() => void keep(entry._id)}
                        className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-copper-bright underline"
                      >
                        Keep
                      </button>
                    )}
                    <button onClick={() => void discard(entry._id)} className="inline-flex min-h-11 items-center px-2 text-sm text-muted hover:text-ink">
                      Delete
                    </button>
                  </>
                )}
              </>
            }
          />
        ))}
      </div>
    </>
  );
}
