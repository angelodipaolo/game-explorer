"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PlaySession } from "@prisma/client";
import { apiError } from "@/components/ui";
import { runFor, runSince } from "@/lib/play/format";
import { RunForm, type RunBody } from "@/components/game/run-form";

/**
 * The primary action, moved above the fold: the open-run banner and the
 * start/queue buttons used to sit ~2,000px down inside Play History. This is
 * the button the app exists for, so it renders directly under the play line
 * — `play-history.tsx` keeps only the past-runs list beneath it.
 *
 * Read-only for a visitor (`canEdit` false): no buttons render, but an open
 * run still shows as a static "Playing now" chip. A visitor should be able to
 * see that a game is being played even though they cannot start or stop one.
 */
export function PlayControls({ gameId, sessions, queued, canEdit }: { gameId: string; sessions: PlaySession[]; queued: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const open = sessions.find((s) => !s.endedAt) ?? null;
  const closed = sessions.filter((s) => s.endedAt);

  async function call(method: "POST" | "PATCH" | "DELETE", url: string, body?: object) {
    setBusy(true);
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!res.ok) throw await apiError(res);
      router.refresh();
      return true;
    } catch (e) {
      alert((e as Error).message);
      // A rejected write usually means this page is out of date — a double-tap
      // on "Start playing" is a 409 because the first tap already opened the
      // run, and the second tab that finished it makes "Finished" a 404. Pull
      // the truth back down rather than leaving the stale buttons on screen.
      router.refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const start = () => call("POST", `/api/games/${gameId}/sessions`, {});
  /**
   * Correcting when this run began (GAMEEXPLOR-0039). The server has always
   * taken it — `startedAt` has been in `sessionPatchSchema` since runs
   * existed — and Play history has always offered it; what was missing was an
   * affordance anywhere near the date itself, ~2,000px above the section that
   * had one. The form closes only on success, so a refused edit (an inverted
   * range, a stale page) leaves the values on screen to fix rather than
   * throwing them away behind a reopened banner.
   */
  const editStart = async (body: RunBody) => {
    if (!open || !(await call("PATCH", `/api/sessions/${open.id}`, body))) return false;
    setEditing(false);
    return true;
  };
  // `endedAt` has to be sent along with `outcome` — the route refuses the two
  // apart (GAMEEXPLOR-0038: closing a run without an end date is a 400, not a
  // default to "now"), so this is the one date the UI, not the owner, is
  // allowed to supply: "Finished" pressed right now means "ended just now".
  const finish = (outcome: "completed" | "abandoned") => open && call("PATCH", `/api/sessions/${open.id}`, { outcome, endedAt: new Date().toISOString() });

  if (!canEdit) {
    if (!open) return queued ? (
      <p className="mt-3 text-sm text-accent-2" data-testid="queued-note">
        Up next.
      </p>
    ) : null;
    // A visitor still sees that this copy is being played — that is a fact
    // about the collection, not a control.
    return (
      <div className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent/15 px-3 text-sm text-accent" data-testid="open-run">
        <span aria-hidden>▶</span> Playing since {runSince(open)} · {runFor(open)}
      </div>
    );
  }

  return (
    <div className="mt-3">
      {open ? (
        <div className="rounded-xl border border-accent/50 bg-accent/10 p-3" data-testid="open-run">
          <div className="font-display text-sm font-bold">
            <span className="text-accent" aria-hidden>▶</span> Playing since {runSince(open)} <span className="font-normal text-muted">· {runFor(open)}</span>
          </div>
          {open.note ? <p className="mt-1 text-sm text-muted">{open.note}</p> : null}
          {/* The date edit, where the date is. `RunForm` is the same component
              Play history opens behind its own Edit — see run-form.tsx for why
              there is not a second one. On the open run it renders the start
              field alone: no end date, no outcome. */}
          {editing ? (
            <div className="mt-3">
              <RunForm initial={open} busy={busy} onCancel={() => setEditing(false)} onSubmit={editStart} />
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => finish("completed")} disabled={busy} className="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink disabled:opacity-40" data-testid="finish-run">
              Finished
            </button>
            <button onClick={() => finish("abandoned")} disabled={busy} className="min-h-11 rounded-xl border border-border bg-surface px-4 text-sm hover:border-muted disabled:opacity-40" data-testid="give-up-run">
              Gave up
            </button>
            {/* After the two outcomes, not before them: this is a correction,
                and Finished is the button this banner exists for. */}
            {editing ? null : (
              <button onClick={() => setEditing(true)} disabled={busy} className="min-h-11 rounded-xl border border-border bg-surface px-4 text-sm hover:border-muted disabled:opacity-40" data-testid="edit-start-date" aria-label={`Change the start date, currently ${runSince(open)}`}>
                Change date
              </button>
            )}
            {/* The mis-tap escape: the run never happened, so it is deleted rather than closed. */}
            <button
              onClick={() => confirm("Undo starting this run? It is removed from the log.") && call("DELETE", `/api/sessions/${open.id}`)}
              disabled={busy}
              className="ml-auto min-h-11 rounded-xl px-3 text-sm text-muted hover:text-text disabled:opacity-40"
              data-testid="undo-run"
            >
              Undo
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={start} disabled={busy} className="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink disabled:opacity-40" data-testid={closed.length ? "play-again" : "start-run"}>
            {closed.length ? "Play again" : "Start playing"}
          </button>
          {/* A copy cannot be both up next and in progress, so this pair only exists while no run is open. */}
          {queued ? (
            <button onClick={() => call("DELETE", `/api/queue/${gameId}`)} disabled={busy} className="min-h-11 rounded-xl border border-accent-2/40 bg-accent-2/10 px-4 text-sm text-accent-2 disabled:opacity-40" data-testid="queue-remove">
              ✓ Up next — remove
            </button>
          ) : (
            <button onClick={() => call("POST", "/api/queue", { ownedGameId: gameId })} disabled={busy} className="min-h-11 rounded-xl border border-border bg-surface px-4 text-sm hover:border-muted disabled:opacity-40" data-testid="queue-add">
              Add to queue
            </button>
          )}
        </div>
      )}
    </div>
  );
}
