import { prisma } from "@/lib/db";
import { matchSimilarToOwned } from "@/lib/owned-match";
import { catalogPlayerData, resolvePlayerProfile, type PlayerProfile } from "@/lib/facts";
import { describePlayers, playersShort, type PlayerTier } from "@/lib/players";
import { platformBySlug } from "@/lib/platforms";
import { copyKey, copyLabel, copyShort, storedFormat, type Format } from "@/lib/formats";
import { resolveTags, type EffectiveTag } from "@/lib/tags";
import { codesFor, type GameCode } from "@/lib/codes/service";
import { mapsFor, type MapWithMarkers } from "@/lib/maps/service";
import { bookmarksFor, type GameBookmark } from "@/lib/bookmarks/service";
import { manualsFor, type ManualWithPages } from "@/lib/manuals/service";
import { entriesFor, type JournalEntry } from "@/lib/journal/service";
import { seriesForGame, type SeriesLink } from "@/lib/series/service";
import { NEVER_PLAYED, listOpenSessions, loadQueue, playStateFor, sessionsFor, type PlaySession, type PlayState, type PlayingCopy } from "@/lib/play/service";

/** The shelf-matching rule now lives in its own module; re-exported so every existing caller (and collection.test.ts) still finds it here. */
export { matchSimilarToOwned };

/**
 * View models the UI reads. Built server-side from local tables only, then
 * handed to the client once so filtering never waits on the network.
 */
export type ShelfGame = {
  id: string;
  title: string;
  /** Catalog name when linked, else the shelf title. */
  name: string;
  /** Primary platform (earliest era) — the one shown first. */
  platform: string;
  platformLabel: string;
  /** Every copy of this game, one per platform. A cross-gen PS4+PS5 purchase, or physical+digital, is ONE shelf entry. */
  copies: ShelfCopy[];
  /** Total copies across platforms. */
  quantity: number;
  igdbId: number | null;
  cover: string | null;
  year: number | null;
  genres: string[];
  themes: string[];
  perspectives: string[];
  rating: number | null;
  /** Minutes to beat "normally", null when unknown. */
  playtime: number | null;
  players: {
    /** The line from `describePlayers` — "1–2 · Local co-op · Together". */
    label: string;
    /**
     * The same line with one qualifier — "1–2 · Local co-op". A two-column
     * phone card is ~170px wide and the full line does not fit next to a
     * playtime; the least important qualifier is dropped rather than
     * ellipsed, which is what `playersShort` does.
     */
    brief: string;
    tier: PlayerTier;
    max: number | null;
    coop: boolean | null;
    multiplayer: boolean | null;
    single: boolean | null;
    simultaneous: boolean | null;
    /** True when any player fact came from a manual/agent source. */
    verified: boolean;
  };
  hasScreenshots: boolean;
  /** Effective tags: IGDB genres/perspectives/themes ∪ yours ∪ agents − hidden. */
  tags: EffectiveTag[];
  /** IGDB ids of similar games (owned or not); resolved by the UI against the shelf. */
  similar: number[];
  summary: string | null;
  /**
   * Derived from the PlaySession log — never a column on OwnedGame. Filled in
   * by `loadShelf` from one `playStateFor` call for the whole shelf.
   */
  play: ShelfPlay;
};

/** `PlayState` without the open session id, which only the game page needs. */
export type ShelfPlay = { status: PlayState["status"]; runs: number; lastPlayedAt: Date | null };

/**
 * One owned copy inside a grouped shelf entry.
 *
 * `platformLabel` is `copyLabel`'s output, not `platformLabel`'s — so a Switch
 * Online copy reads "N64 · Switch Online" everywhere a cartridge reads "N64",
 * and no component has to know that the distinction exists (GAMEEXPLOR-0040).
 *
 * `platformShort` is the same fact for a chip: "N64 · NSO". Both are built
 * here rather than one being derived from the other in a component, because
 * the card joins *several* copies into one chip — "N64 · Switch Online · SNES"
 * reads as three platforms, and "N64 · NSO · SNES" reads as two copies of
 * which one is a subscription.
 */
export type ShelfCopy = { ownedId: string; platform: string; format: Format; platformLabel: string; platformShort: string; quantity: number };

/**
 * Play state for a grouped entry, across every copy of the game.
 *
 * `playing` if **any** copy has an open run; else `played` if any copy has a
 * finished one; else `never`. `runs` is the sum and `lastPlayedAt` the latest
 * of the two. The grouped card answers "am I in the middle of this game" — and
 * you are, whichever machine the cartridge is in.
 */
function rollUpPlay(a: ShelfPlay, b: ShelfPlay): ShelfPlay {
  return {
    status: a.status === "playing" || b.status === "playing" ? "playing" : a.status === "played" || b.status === "played" ? "played" : "never",
    runs: a.runs + b.runs,
    lastPlayedAt: !a.lastPlayedAt ? b.lastPlayedAt : !b.lastPlayedAt ? a.lastPlayedAt : a.lastPlayedAt > b.lastPlayedAt ? a.lastPlayedAt : b.lastPlayedAt,
  };
}

/**
 * Group owned rows into shelf entries: same IGDB game (or same shelf title
 * when unlinked) on several platforms collapses into one entry. Platforms are
 * ordered by era so the primary is the oldest system. Play state rolls up with
 * `rollUpPlay`.
 */
export function groupShelf(rows: ShelfGame[]): ShelfGame[] {
  const groups = new Map<string, ShelfGame>();
  for (const r of rows) {
    const key = r.igdbId != null ? `c:${r.igdbId}` : `t:${r.name.toLowerCase()}`;
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { ...r, copies: [...r.copies] });
      continue;
    }
    for (const c of r.copies) {
      // Platform *and* format: a cartridge and a Switch Online copy of one
      // game are two copies, not one with a quantity of two. They are played
      // differently and only one of them survives a lapsed subscription.
      const existing = g.copies.find((x) => x.platform === c.platform && x.format === c.format);
      if (existing) existing.quantity += c.quantity;
      else g.copies.push(c);
    }
    g.quantity += r.quantity;
    g.play = rollUpPlay(g.play, r.play);
    // Facts may live on any copy; prefer the copy that knows more.
    if (g.players.tier === "unknown" && r.players.tier !== "unknown") g.players = r.players;
    if (g.playtime == null && r.playtime != null) g.playtime = r.playtime;
    for (const t of r.tags) if (!g.tags.some((x) => x.key === t.key)) g.tags = [...g.tags, t];
  }
  for (const g of groups.values()) {
    g.copies.sort((a, b) => (platformBySlug(a.platform)?.year ?? 9999) - (platformBySlug(b.platform)?.year ?? 9999));
    g.id = g.copies[0].ownedId;
    g.platform = g.copies[0].platform;
    g.platformLabel = g.copies[0].platformLabel;
  }
  return [...groups.values()];
}

/**
 * The shelf's player view model: the raw three-valued facts the filters read,
 * plus the one line `src/lib/players.ts` says they add up to. The label is
 * built here, on the server, so no component ever invents its own phrasing.
 */
export function profileToShelfPlayers(p: PlayerProfile): ShelfGame["players"] {
  const d = describePlayers(p);
  return {
    label: d.short,
    brief: playersShort(d, 1, true),
    tier: d.tier,
    max: p.maxPlayers.value,
    coop: p.coop.value,
    multiplayer: p.multiplayer.value,
    single: p.singlePlayer.value,
    simultaneous: p.simultaneousPlay.value,
    verified: d.verified,
  };
}

function arr(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export async function loadShelf(): Promise<ShelfGame[]> {
  const rows = await loadOwnedRows();
  // ONE query for the play state of the entire shelf — never a per-game round
  // trip — merged per copy *before* grouping, so groupShelf can roll it up.
  const play = await playStateFor(rows.map((r) => r.id));
  for (const r of rows) {
    const s = play.get(r.id);
    if (s) r.play = { status: s.status, runs: s.runs, lastPlayedAt: s.lastPlayedAt };
  }
  return groupShelf(rows);
}

/**
 * One ShelfGame per owned row, before grouping. `play` is left at
 * `NEVER_PLAYED` here; `loadShelf` fills it in for every row in one query.
 *
 * `ids` narrows the query to specific owned copies, which is what `/playing`
 * needs: that page is a handful of rows and has no business pulling the whole
 * collection through Prisma to find them. Called with no argument the query is
 * unchanged — `loadShelf` depends on that.
 */
export async function loadOwnedRows(ids?: string[]): Promise<ShelfGame[]> {
  const owned = await prisma.ownedGame.findMany({ ...(ids ? { where: { id: { in: ids } } } : {}), include: { catalogGame: true, facts: true, tags: true }, orderBy: { title: "asc" } });
  return owned.map((g) => {
    const c = g.catalogGame;
    const profile = resolvePlayerProfile(
      catalogPlayerData(c),
      g.facts,
    );
    const playtimeFact = profile.playtimeMinutes;
    return {
      id: g.id,
      title: g.title,
      name: c?.name ?? g.title,
      platform: g.platform,
      platformLabel: copyLabel(g.platform, g.format),
      copies: [{ ownedId: g.id, platform: g.platform, format: storedFormat(g.format), platformLabel: copyLabel(g.platform, g.format), platformShort: copyShort(g.platform, g.format), quantity: g.quantity }],
      quantity: g.quantity,
      igdbId: c?.igdbId ?? null,
      cover: c?.coverImageId ?? null,
      year: c?.firstReleaseDate ? c.firstReleaseDate.getUTCFullYear() : null,
      genres: c ? arr(c.genres) : [],
      themes: c ? arr(c.themes) : [],
      perspectives: c ? arr(c.playerPerspectives) : [],
      rating: c?.rating != null ? Math.round(c.rating) : null,
      playtime: playtimeFact.value,
      players: profileToShelfPlayers(profile),
      hasScreenshots: c ? arr(c.screenshots).length > 0 : false,
      tags: resolveTags({ genres: c ? arr(c.genres) : [], perspectives: c ? arr(c.playerPerspectives) : [], themes: c ? arr(c.themes) : [] }, g.tags),
      similar: c ? (JSON.parse(c.similarGameIds) as number[]) : [],
      summary: c?.summary ?? null,
      play: { ...NEVER_PLAYED },
    };
  });
}

/** One row of the main menu's platform list. */
export type PlatformCount = { slug: string; label: string; count: number };

/**
 * The platform list the global menu draws, counted in the database rather than
 * from a loaded shelf: since GAMEEXPLOR-0018 the drawer is on every page, and
 * most of them have no reason to pull the whole collection into memory.
 *
 * The numbers have to agree with the shelf's own or the menu lies, so they are
 * computed the way `facets()` and `groupShelf` compute them. A platform's
 * count is its *copies* — one per platform per grouped game, so two rows of
 * the same cartridge on the same system count once, exactly as `groupShelf`
 * merges them. `total` is the number of grouped entries, which is the
 * "All N games" the shelf prints; grouping by `catalogGameId` partitions the
 * rows identically to `groupShelf`'s `igdbId`, since the two are the same key.
 *
 * Keyed on `copyKey`, like `facets()`, so a Switch Online copy is its own row
 * with its own count (GAMEEXPLOR-0040). It has to be: each row links to
 * `/shelf?platform=<slug>`, and a drawer that counted NSO copies under "N64"
 * would send you to a page showing fewer games than the number you tapped.
 */
export async function platformCounts(): Promise<{ platforms: PlatformCount[]; total: number }> {
  // No `catalogGame` join: the only place a catalog name could be read is the
  // branch where `catalogGameId` is null, and there the relation is null too —
  // so `name` there is always the shelf title, which is exactly what
  // `groupShelf` falls back to.
  const rows = await prisma.ownedGame.findMany({ select: { platform: true, format: true, catalogGameId: true, title: true } });
  const groups = new Set<string>();
  const copies = new Set<string>();
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = r.catalogGameId != null ? `c:${r.catalogGameId}` : `t:${r.title.toLowerCase()}`;
    groups.add(key);
    const slug = copyKey(r.platform, r.format);
    const copy = `${key}|${slug}`;
    if (copies.has(copy)) continue;
    copies.add(copy);
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  return {
    // Biggest shelf first, then alphabetical: `findMany` has no order here, and
    // a menu whose rows swap places between page loads is unusable.
    platforms: [...counts].map(([slug, count]) => ({ slug, label: copyLabel(slug.split(".")[0], slug.split(".")[1]), count })).sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug)),
    total: groups.size,
  };
}

export type GameDetail = ShelfGame & {
  storyline: string | null;
  developers: string[];
  publishers: string[];
  keywords: string[];
  platformNames: string[];
  screenshots: { imageId: string; width: number | null; height: number | null }[];
  ratingCount: number | null;
  playtimeRange: { hastily: number | null; normally: number | null; completely: number | null };
  profile: PlayerProfile;
  completeness: string | null;
  condition: string | null;
  notes: string | null;
  matchConfidence: number | null;
  matchSource: string | null;
  similarGames: SimilarGame[];
  /** Genre-overlap fallback when IGDB's similar list finds nothing owned. */
  related: ShelfGame[];
  /** IGDB tags hidden on this game, so they can be shown again. */
  hiddenTags: { key: string; tag: string }[];
  /** Passwords and cheat codes for this copy, in display order. */
  codes: GameCode[];
  /** Interactive maps for this copy, with markers, in display order. */
  maps: MapWithMarkers[];
  /** Links kept for this copy — guides, wikis, longplays — grouped by kind. */
  bookmarks: GameBookmark[];
  /** Scanned manuals for this copy, with their pages in reading order. */
  manuals: ManualWithPages[];
  /** Runs at this copy, newest first. Play state is derived from these, never stored. */
  sessions: PlaySession[];
  /** Notes and photos for this copy, newest first. */
  journal: JournalEntry[];
  /** Whether this copy is in the one "up next" queue. A copy with an open run never is. */
  queued: boolean;
  /** The series this game is part of — "Part of Final Fantasy →". Empty for an unlinked cartridge. */
  series: SeriesLink[];
  /**
   * Per-platform ownership detail for the "This copy" section (GAMEEXPLOR-0023):
   * `completeness`/`condition`/`notes`/match info live on `OwnedGame`, one row
   * per platform, while `copies` above (shared with the shelf) carries only
   * what grouping needs. A two-platform game gets two blocks, each with its
   * own condition and its own price links.
   */
  copyDetails: CopyDetail[];
};

export type CopyDetail = {
  ownedId: string;
  platform: string;
  format: Format;
  platformLabel: string;
  completeness: string | null;
  condition: string | null;
  notes: string | null;
  igdbId: number | null;
  matchConfidence: number | null;
  matchSource: string | null;
};

export type SimilarGame = { igdbId: number; name: string; cover: string | null; year: number | null; ownedId: string | null; platformLabel: string | null };

/**
 * "More like this" by tag overlap, using the effective tags (IGDB's plus yours
 * and an agent's, minus hidden) so tagging shapes what shows up here.
 */
export function relatedOnShelf(game: ShelfGame, shelf: ShelfGame[], n = 8): ShelfGame[] {
  const tags = new Set(game.tags.map((t) => t.key));
  if (!tags.size) return [];
  const genreKeys = new Set(game.genres.map((g) => g.toLowerCase()));
  return shelf
    .filter((g) => g.id !== game.id)
    .map((g) => {
      const overlap = g.tags.filter((t) => tags.has(t.key)).length;
      // A shared non-IGDB tag (yours/agent) is a strong signal: it was chosen, not inferred.
      const chosen = g.tags.filter((t) => t.source !== "igdb" && tags.has(t.key)).length;
      const genreHit = g.genres.some((t) => genreKeys.has(t.toLowerCase())) ? 1 : 0;
      return { g, score: overlap + chosen * 2 + genreHit * 2 + (g.copies.some((c) => game.copies.some((d) => d.platform === c.platform)) ? 0.5 : 0) };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score || (b.g.rating ?? 0) - (a.g.rating ?? 0))
    .slice(0, n)
    .map((x) => x.g);
}

export async function loadGame(id: string): Promise<GameDetail | null> {
  const g = await prisma.ownedGame.findUnique({ where: { id }, include: { catalogGame: true, facts: true, tags: true } });
  if (!g) return null;
  const c = g.catalogGame;
  const allShelf = await loadShelf();
  const shelf = allShelf.find((s) => s.copies.some((c) => c.ownedId === id))!;
  const similarIds = c ? (JSON.parse(c.similarGameIds) as number[]) : [];
  const [similarCatalog, ownedLinks, codes, maps, bookmarks, manuals, sessions, journal, queueEntry, series, copyRows] = await Promise.all([
    similarIds.length ? prisma.catalogGame.findMany({ where: { igdbId: { in: similarIds } } }) : Promise.resolve([]),
    prisma.ownedGame.findMany({ where: { catalogGameId: { not: null } }, select: { id: true, catalogGameId: true, platform: true, format: true, catalogGame: { select: { parentIgdbId: true } } } }),
    codesFor(id),
    mapsFor(id),
    bookmarksFor(id),
    manualsFor(id),
    sessionsFor(id),
    entriesFor(id),
    prisma.queueEntry.findUnique({ where: { ownedGameId: id }, select: { id: true } }),
    // Constant queries, not one per series: `seriesForGame` looks the id up
    // directly and rides along in this same round of parallel work.
    seriesForGame({ igdbId: c?.igdbId ?? null, parentIgdbId: c?.parentIgdbId ?? null }),
    // One row per platform this grouped game is on — "This copy" (step 6)
    // shows a block per copy, each with its own completeness/condition/notes.
    prisma.ownedGame.findMany({ where: { id: { in: shelf.copies.map((cp) => cp.ownedId) } }, select: { id: true, completeness: true, condition: true, notes: true, catalogGameId: true, matchConfidence: true, matchSource: true } }),
  ]);
  const copyDetailById = new Map(copyRows.map((r) => [r.id, r]));
  const copyDetails: CopyDetail[] = shelf.copies.map((cp) => {
    const r = copyDetailById.get(cp.ownedId);
    return {
      ownedId: cp.ownedId,
      platform: cp.platform,
      format: cp.format,
      platformLabel: cp.platformLabel,
      completeness: r?.completeness ?? null,
      condition: r?.condition ?? null,
      notes: r?.notes ?? null,
      igdbId: r?.catalogGameId ?? null,
      matchConfidence: r?.matchConfidence ?? null,
      matchSource: r?.matchSource ?? null,
    };
  });
  const ownedMatches = matchSimilarToOwned(
    similarIds,
    new Map(similarCatalog.map((x) => [x.igdbId, x.parentIgdbId])),
    ownedLinks.map((o) => ({ id: o.id, catalogGameId: o.catalogGameId, parentIgdbId: o.catalogGame?.parentIgdbId ?? null })),
  );
  const platformOfOwned = new Map(ownedLinks.map((o) => [o.id, copyLabel(o.platform, o.format)]));
  const seenOwned = new Set<string>();
  const similarGames: SimilarGame[] = [];
  for (const sid of similarIds) {
    const x = similarCatalog.find((c) => c.igdbId === sid);
    if (!x) continue;
    const ownedId = ownedMatches.get(x.igdbId) ?? null;
    if (ownedId) {
      if (ownedId === id || seenOwned.has(ownedId)) continue;
      seenOwned.add(ownedId);
    }
    similarGames.push({
      igdbId: x.igdbId,
      name: x.name,
      cover: x.coverImageId,
      year: x.firstReleaseDate ? x.firstReleaseDate.getUTCFullYear() : null,
      ownedId,
      platformLabel: ownedId ? platformOfOwned.get(ownedId)! : (arr(x.platformNames).map((n) => platformBySlug(n)?.short ?? n)[0] ?? null),
    });
  }
  similarGames.sort((a, b) => Number(!!b.ownedId) - Number(!!a.ownedId));
  const related = relatedOnShelf(shelf, allShelf, 12).filter((r) => !seenOwned.has(r.id));
  const profile = resolvePlayerProfile(
    catalogPlayerData(c),
    g.facts,
  );
  return {
    ...shelf,
    storyline: c?.storyline ?? null,
    developers: c ? arr(c.developers) : [],
    publishers: c ? arr(c.publishers) : [],
    keywords: c ? arr(c.keywords) : [],
    platformNames: c ? arr(c.platformNames) : [],
    screenshots: c ? (JSON.parse(c.screenshots) as GameDetail["screenshots"]) : [],
    ratingCount: c?.ratingCount ?? null,
    playtimeRange: { hastily: c?.ttbHastily ?? null, normally: c?.ttbNormally ?? null, completely: c?.ttbCompletely ?? null },
    profile,
    completeness: g.completeness,
    condition: g.condition,
    notes: g.notes,
    matchConfidence: g.matchConfidence,
    matchSource: g.matchSource,
    similarGames,
    related,
    hiddenTags: g.tags.filter((t) => t.source === "igdb-hide").map((t) => ({ key: t.key, tag: t.tag })),
    codes,
    maps,
    bookmarks,
    manuals,
    sessions,
    journal,
    queued: queueEntry != null,
    series,
    copyDetails,
  };
}

/* ----------------------------------------------------------------- /playing */

export type PlayingGame = {
  ownedGameId: string;
  name: string;
  cover: string | null;
  platformLabel: string;
  /**
   * The chip form, `N64 · NSO` (GAMEEXPLOR-0040). `/playing`'s caption is one
   * line on a ~160px card and it spends the rest of that line on how long the
   * run has been going, so the long "N64 · Switch Online" truncates the part
   * you came to read. The game page, which has a paragraph, uses the long one.
   */
  platformShort: string;
  /**
   * The whole shelf entry for this copy, so `/playing` can filter with the
   * shelf's own `verdictFor`/`facets` instead of growing a second filter
   * vocabulary (GAMEEXPLOR-0015). It is per **owned copy** and deliberately
   * ungrouped: you play a specific cartridge, and `groupShelf` would collapse
   * two copies of one game into a single entry and take the queue's
   * `ownedGameId` keys with it.
   */
  game: ShelfGame;
};
/**
 * An open run, with the last thing written during it as the "where I left off"
 * line.
 *
 * `startedPrecision` travels with `startedAt` and is not optional: `/playing`
 * is the most-looked-at page in the app, and a run the owner recorded as
 * "August 2026" reading back as "since 1 Aug 2026" there is exactly the
 * invented day GAMEEXPLOR-0037 exists to delete. The pair goes through
 * `runSince` in `src/lib/play/format.ts`; nothing here renders it.
 */
export type InProgressRow = PlayingGame & {
  sessionId: string;
  startedAt: Date;
  startedPrecision: string;
  note: string | null;
  lastEntry: { title: string | null; body: string | null; occurredAt: Date } | null;
};
export type QueuedRow = PlayingGame & { position: number; note: string | null };

/**
 * The two lists behind `/playing`: runs in progress, and the ordered queue.
 * Disjoint by construction — starting a run dequeues the copy in the same
 * transaction (see src/lib/play/service.ts).
 */
export async function loadPlaying(): Promise<{ inProgress: InProgressRow[]; upNext: QueuedRow[] }> {
  // Both queries already carry the copy and its catalog entry, so the name,
  // cover and platform below cost nothing extra.
  const [open, queue] = await Promise.all([listOpenSessions(), loadQueue()]);
  if (!open.length && !queue.length) return { inProgress: [], upNext: [] };
  const ids = [...new Set([...open.map((s) => s.ownedGameId), ...queue.map((q) => q.ownedGameId)])];
  // Two more queries, both bounded by the ids above rather than by the size of
  // the collection: the shelf entries the filters read, and one pass over the
  // session log for their play state — merged exactly the way `loadShelf`
  // merges it, minus the grouping.
  const [shelfRows, play, entries] = await Promise.all([
    loadOwnedRows(ids),
    playStateFor(ids),
    // Only entries written during one of the open runs: a note from a
    // playthrough three years ago is not where you left off this time.
    open.length
      ? prisma.journalEntry.findMany({ where: { sessionId: { in: open.map((s) => s.id) } }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }] })
      : Promise.resolve([]),
  ]);
  const shelf = new Map<string, ShelfGame>();
  for (const r of shelfRows) {
    const s = play.get(r.id);
    if (s) r.play = { status: s.status, runs: s.runs, lastPlayedAt: s.lastPlayedAt };
    shelf.set(r.id, r);
  }
  const game = (o: PlayingCopy): PlayingGame | null => {
    // Both lists are foreign-keyed to OwnedGame, so a miss here is not a state
    // the database can hold; the null is only so a row can be dropped rather
    // than crash the page if one ever slips through.
    const g = shelf.get(o.id);
    if (!g) return null;
    return {
      ownedGameId: o.id,
      name: o.catalogGame?.name ?? o.title,
      cover: o.catalogGame?.coverImageId ?? null,
      platformLabel: copyLabel(o.platform, o.format),
      platformShort: copyShort(o.platform, o.format),
      game: g,
    };
  };
  const inProgress: InProgressRow[] = [];
  for (const s of open) {
    const base = game(s.ownedGame);
    if (!base) continue;
    const e = entries.find((x) => x.sessionId === s.id);
    inProgress.push({ ...base, sessionId: s.id, startedAt: s.startedAt, startedPrecision: s.startedPrecision, note: s.note, lastEntry: e ? { title: e.title, body: e.body, occurredAt: e.occurredAt } : null });
  }
  const upNext: QueuedRow[] = [];
  for (const q of queue) {
    const base = game(q.ownedGame);
    if (!base) continue;
    upNext.push({ ...base, position: q.position, note: q.note });
  }
  return { inProgress, upNext };
}
