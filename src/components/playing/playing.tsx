"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { InProgressRow, QueuedRow } from "@/lib/collection";
import type { Viewer } from "@/lib/viewer";
import { activeFilterCount, facets as buildFacets, orderRuns, splitInOrder } from "@/lib/filters";
import type { Filters } from "@/lib/filters";
import { Button, cx } from "@/components/ui";
import { FilterBar } from "@/components/filters/filter-bar";
import { shelfGrid } from "@/components/shelf/grid";
import { useFilters } from "@/components/shelf/use-filters";
import { PlayingCard, RunCaption } from "./playing-card";
import { QueueList } from "./queue-list";

/**
 * `/playing`, with the shelf's filters over it (GAMEEXPLOR-0015). The page is
 * two ordered lists — open runs and the curated queue — and the order is the
 * whole point of both, so filtering here only ever *removes* rows.
 *
 * `sortGames` is still nowhere in this file, and that is the distinction worth
 * keeping: the shelf sorts *games* by title, year or rating, and neither of
 * these lists is a shelf. The queue's order is the owner's plan and no control
 * reorders it from here. In progress has exactly one axis, the run's own start
 * date, and `orderRuns` is what turns it round (GAMEEXPLOR-0039).
 *
 * `useFilters` is used without `scrollTopOnChange`: that is the shelf's
 * behaviour, where a filter change is a screenful of different games. This
 * page is a handful of rows and jumping it would just feel like a glitch.
 *
 * Both lists are grids of the shelf's `GameCard` (GAMEEXPLOR-0026) — same
 * width as the shelf, same card — with the run context as a caption under
 * each. See `playing-card.tsx`.
 */
export function Playing({ inProgress, upNext, viewer }: { inProgress: InProgressRow[]; upNext: QueuedRow[]; viewer: Viewer }) {
  const [filters, set, reset] = useFilters();
  const active = activeFilterCount(filters);
  // Facets over both lists at once, so the sheet offers the platforms and tags
  // that are actually on this page with counts that add up — a "SNES (12)"
  // borrowed from the shelf would be a lie here.
  const facets = useMemo(() => buildFacets([...inProgress, ...upNext].map((r) => r.game)), [inProgress, upNext]);
  // `splitInOrder`, never `applyFilters`: the latter re-sorts by the shelf's
  // `sort`, and the queue's curated `position` is the content of that list.
  //
  // In progress is the one list with an order the owner may change, and
  // `orderRuns` runs *before* the split so the three-valued grouping is
  // applied to the order that will be rendered (GAMEEXPLOR-0039). Sorting
  // after the split would re-order `kept` and undo the thing `splitInOrder`
  // exists to guarantee.
  const open = useMemo(() => shown(splitInOrder(orderRuns(inProgress, filters), filters)), [inProgress, filters]);
  const queue = useMemo(() => shown(splitInOrder(upNext, filters)), [upNext, filters]);

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16">
      <h1 className="mt-5 font-display text-2xl font-bold tracking-tight sm:text-3xl">Now playing</h1>

      <div className="mt-4">
        <FilterBar filters={filters} set={set} reset={reset} facets={facets} viewer={viewer} confirmed={open.confirmed.length + queue.confirmed.length} maybe={open.maybe.length + queue.maybe.length} filterLabel="Filter what you're playing" />
      </div>

      <section className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <SectionHeading label="In progress" shown={open.shown} total={inProgress.length} active={active} />
          {/* Offered only when there is an order to change. One run cannot be
              sorted, and two barely can, but the control is about the pile of
              half-finished games — so it appears as soon as there is a pile. */}
          {inProgress.length > 1 ? <RunOrder value={filters.runs} set={set} /> : null}
        </div>
        {open.shown ? (
          <div className={shelfGrid} role="list" data-testid="in-progress">
            {open.kept.map((r, i) => (
              // `RunCaption` with `leftOff`: the last thing written during this
              // run, else the run's own note. The ▶ Playing badge is the card's.
              <PlayingCard key={r.sessionId} row={r} dim={open.dim.has(r.ownedGameId)} priority={i < 6} testId="playing-row" caption={<RunCaption row={r} leftOff />} />
            ))}
          </div>
        ) : inProgress.length ? (
          // Hidden by the filter, not absent. Saying "nothing on the go" here
          // would be a lie about the shelf rather than a fact about the filter.
          <FilteredEmpty what="run" hidden={inProgress.length} reset={reset} testId="in-progress-filtered-empty" />
        ) : (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted" data-testid="in-progress-empty">
            Nothing on the go.{" "}
            <Link href="/shelf?play=never" className="text-accent-2 underline">
              Find something you have never played
            </Link>
            .
          </p>
        )}
        {open.maybe.length ? <MaybeNote n={open.maybe.length} /> : null}
      </section>

      <section className="mt-8">
        <SectionHeading label="Up next" shown={queue.shown} total={upNext.length} active={active} />
        {queue.shown ? (
          <>
            {/* `locked`: the reorder endpoint takes the whole queue as one
                permutation, and a filtered list is not one. See QueueList. */}
            <QueueList rows={queue.kept} canEdit={viewer.canEdit} locked={active > 0} dim={queue.dim} onClearFilters={reset} />
            {queue.maybe.length ? <MaybeNote n={queue.maybe.length} /> : null}
          </>
        ) : upNext.length ? (
          <FilteredEmpty what="queued game" hidden={upNext.length} reset={reset} testId="queue-filtered-empty" />
        ) : (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted" data-testid="queue-empty">
            The queue is empty. Open a game and tap <span className="text-text">Add to queue</span> —{" "}
            <Link href="/shelf" className="text-accent-2 underline">
              back to the shelf
            </Link>
            .
          </p>
        )}
      </section>
    </main>
  );
}

/** "In progress · 2 of 5" under a filter; "In progress · 5" without one. */
/**
 * How many rows a section will draw, and which of them are the "could work"
 * ones — by id, not by position. Dimming has to be a property of the row and
 * not a boundary index, because these lists render `kept`, in their own order,
 * with the maybes left where they belong rather than swept to the end.
 */
function shown<T extends { ownedGameId: string }>(s: { confirmed: T[]; maybe: T[]; kept: T[]; excluded: number }) {
  return { ...s, shown: s.kept.length, dim: new Set(s.maybe.map((r) => r.ownedGameId)) };
}

/**
 * Newest first, or longest running first (GAMEEXPLOR-0039).
 *
 * Two buttons rather than a `<select>`: there are exactly two orders and the
 * page is read one-handed on a phone, where a native select is a modal sheet
 * for a binary choice. The state is the URL (`?runs=longest`), so the view the
 * owner is looking at stays linkable — the same rule the filters follow.
 */
function RunOrder({ value, set }: { value: Filters["runs"]; set: (patch: Partial<Filters>) => void }) {
  return (
    <div className="mb-3 inline-flex rounded-full border border-border p-0.5 text-xs" role="group" aria-label="Order runs by" data-testid="run-order">
      {(["recent", "longest"] as const).map((v) => (
        <button
          key={v}
          onClick={() => set({ runs: v })}
          aria-pressed={value === v}
          className={cx("tap-44 min-h-8 rounded-full px-3", value === v ? "bg-surface font-semibold text-text" : "text-muted hover:text-text")}
          data-testid={`run-order-${v}`}
        >
          {v === "recent" ? "Recently started" : "Longest running"}
        </button>
      ))}
    </div>
  );
}

function SectionHeading({ label, shown, total, active }: { label: string; shown: number; total: number; active: number }) {
  return (
    <h2 className="mb-3 font-display text-base font-bold">
      {label} {total ? <span className="text-muted">· {active ? `${shown} of ${total}` : total}</span> : null}
    </h2>
  );
}

/**
 * The dimmed rows have no data either way — they are not confirmed and were
 * not ruled out. The shelf marks the boundary with a divider, which it can do
 * because it groups them; these lists keep their own order and dim in place,
 * so the note names them rather than pointing at a boundary.
 */
function MaybeNote({ n }: { n: number }) {
  return (
    <p className="mt-2 text-xs text-muted">
      {n === 1 ? "One dimmed game has" : `${n} dimmed games have`} no data either way.
    </p>
  );
}

function FilteredEmpty({ what, hidden, reset, testId }: { what: string; hidden: number; reset: () => void; testId: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted" data-testid={testId}>
      <p>
        {hidden === 1 ? `The one ${what} here does not` : `None of the ${hidden} ${what}s here`} match the filters.
      </p>
      <Button variant="ghost" className="mt-3" onClick={reset}>
        Clear filters
      </Button>
    </div>
  );
}
