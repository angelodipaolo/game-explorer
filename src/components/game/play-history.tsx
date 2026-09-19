"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PlaySession } from "@prisma/client";
import { apiError, cx } from "@/components/ui";
import { Section, openSection } from "@/components/game/section";
import { runDates } from "@/lib/play/format";
import { RunForm } from "@/components/game/run-form";

/**
 * Every run for one owned copy: the log this game's play state is derived
 * from. There is no status column anywhere behind this — an open run is a row
 * with no `endedAt`, and that is the only definition of "playing now".
 *
 * The start/finish buttons live in `play-controls.tsx`, in the header block
 * above the fold — this component keeps the list, its edit toggle, and the
 * add-a-run form. Both stay client components hitting the same endpoints and
 * calling `router.refresh()`; there is no shared state to thread, the server
 * refresh reconciles them.
 *
 * The inline-editor pattern from TagEditor: read-only until you toggle Edit,
 * every write goes through the API and ends in `router.refresh()`, and every
 * control is a 44px tap target because the whole point is tapping "Finished"
 * on the couch with a controller in the other hand.
 *
 * ## The open run is a row here too (GAMEEXPLOR-0037)
 *
 * It did not used to be: the list was `sessions.filter(s => s.endedAt)` while
 * the heading counted `sessions.length`, so a copy with a run in progress
 * rendered "Play history · 3" over two rows. Worse, an open run's dates could
 * not be edited anywhere in the UI at all — only through `PATCH
 * /api/sessions/:id` — which made "let me set when I actually started this"
 * impossible for the run it most often applies to.
 *
 * The row is **read-and-edit only**. Finished / Gave up / Undo stay above the
 * fold where GAMEEXPLOR-0023 put them on purpose; a second copy of the primary
 * action two thousand pixels down is how two buttons for one thing start
 * disagreeing about which is enabled.
 */

const OUTCOME_LABEL: Record<string, string> = { playing: "Playing", completed: "Finished it", abandoned: "Gave up" };

export function PlayHistory({ gameId, sessions, canEdit }: { gameId: string; sessions: PlaySession[]; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [pastOpen, setPastOpen] = useState(false);

  const open = sessions.find((s) => !s.endedAt) ?? null;
  // The open run sorts first, and that sort lives **here rather than in
  // `sessionsFor`**. That query is the agent-facing contract behind `GET
  // /api/games/:id/sessions` and `gx play list`, and its documented order
  // ("newest first, undated last") must not shift under agents for a UI
  // reason. It matters more than it sounds now that a run can be backdated: an
  // open run started in 2019 would otherwise sort below a closed run from 2024
  // and read as history rather than as what you are playing.
  const rows = open ? [open, ...sessions.filter((s) => s.endedAt)] : sessions;

  async function call(method: "POST" | "PATCH" | "DELETE", url: string, body?: object) {
    setBusy(true);
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!res.ok) throw await apiError(res);
      setEditId(null);
      setPastOpen(false);
      router.refresh();
      return true;
    } catch (e) {
      alert((e as Error).message);
      router.refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const editButton =
    rows.length && canEdit ? (
      <button onClick={() => setEditing((e) => !e)} className="tap-44 min-h-8 rounded-full border border-border px-3 text-xs text-muted hover:border-muted hover:text-text" data-testid="edit-runs">
        {editing ? "Done" : "Edit"}
      </button>
    ) : null;

  // Nothing to read here yet — the CTA lives above the fold now — so this
  // stays a quiet closed row, the add affordance in the header instead of an
  // open drawer of onboarding copy (GAMEEXPLOR-0023 round 2, item E).
  const emptyAddButton =
    !rows.length && canEdit ? (
      <button
        onClick={() => {
          openSection("play");
          setPastOpen(true);
        }}
        className="tap-44 min-h-8 rounded-full border border-border px-3 text-xs text-muted hover:border-muted hover:text-text"
        data-testid="add-past-run-empty"
      >
        + Add a run
      </button>
    ) : null;

  return (
    <Section id="play" title="Play history" count={sessions.length} testId="play-history" collapsible defaultOpen={rows.length > 0} storageKey="play" action={editButton} emptyAction={emptyAddButton} className="max-w-3xl">
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          {rows.map((s) =>
            editId === s.id ? (
              <li key={s.id}>
                <RunForm
                  initial={s}
                  busy={busy}
                  onCancel={() => setEditId(null)}
                  onSubmit={(body) => call("PATCH", `/api/sessions/${s.id}`, body)}
                  // "Still playing it" needs a start to resume from, and an
                  // undated run's is the day it was typed in. The service
                  // refuses it too; this keeps the button off the screen. An
                  // already-open run has nothing to reopen.
                  onReopen={s.undated || !s.endedAt ? undefined : () => call("PATCH", `/api/sessions/${s.id}`, { endedAt: null })}
                  // Undoing an open run is the "Undo" button above the fold,
                  // beside the Finished it duplicates. One delete, one place.
                  onDelete={s.endedAt ? () => confirm("Delete this run? Anything written during it stays in the journal.") && call("DELETE", `/api/sessions/${s.id}`) : undefined}
                />
              </li>
            ) : (
              <li key={s.id} className={cx("flex items-start justify-between gap-3 rounded-xl border p-3", s.endedAt ? "border-border bg-surface" : "border-accent/40 bg-accent/5")} data-testid="run-row">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {/* An undated run's timestamps are the day it was typed in, so
                        they are never shown — "at some point" is the whole claim. */}
                    {s.undated ? (
                      <span className="text-muted" data-testid="run-undated">
                        Played · date unknown
                      </span>
                    ) : (
                      // Never spelled here: `runDates` is the one place a run's
                      // dates become words, so a month-precision run reads
                      // "Aug 2026" in this row, in the banner above and in the
                      // journal's run headings below, and never "1 Aug 2026".
                      <span data-testid="run-dates">{runDates(s)}</span>
                    )}
                    <span className={cx("ml-2 text-xs", s.outcome === "completed" ? "text-good" : s.outcome === "playing" ? "text-accent" : "text-muted")}>{OUTCOME_LABEL[s.outcome] ?? s.outcome}</span>
                  </div>
                  {s.note ? <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{s.note}</p> : null}
                </div>
                {editing && canEdit ? (
                  <button onClick={() => setEditId(s.id)} disabled={busy} className="min-h-11 shrink-0 rounded-lg border border-border px-3 text-xs text-muted hover:border-muted hover:text-text" aria-label={s.undated ? "Edit the run with no dates" : `Edit the run from ${runDates(s)}`}>
                    Edit
                  </button>
                ) : null}
              </li>
            ),
          )}
        </ul>
      ) : null}

      {canEdit ? (
        <div className="mt-3">
          {pastOpen ? (
            // `canStartRun` is what hides the "Still playing" option when this
            // copy already has one open: the only possible outcome of choosing
            // it would be the 409 the service returns, and an option that can
            // only fail is not an option. The 409 stays as the backstop for
            // the second-tab case, where this component's `sessions` are stale.
            <RunForm past canStartRun={!open} busy={busy} onCancel={() => setPastOpen(false)} onSubmit={(body) => call("POST", `/api/games/${gameId}/sessions`, body)} />
          ) : (
            <button onClick={() => setPastOpen(true)} className="min-h-11 rounded-xl border border-dashed border-border px-4 text-sm text-muted hover:border-muted hover:text-text" data-testid="add-past-run">
              + Add a run
            </button>
          )}
        </div>
      ) : null}
      {!sessions.length && !pastOpen ? <p className="mt-2 text-xs text-faint">Runs at this copy. Finishing one keeps its dates and its journal, so a replay in three years is its own run.</p> : null}
    </Section>
  );
}
