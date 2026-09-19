import { platformLabel } from "./platforms";

/**
 * **How a copy is had, and the one place a copy's platform becomes words**
 * (GAMEEXPLOR-0040).
 *
 * `src/lib/platforms.ts` answers "what console is this game on". This file
 * answers "and how do you have it", and owns the label that joins the two —
 * the same stance `src/lib/players.ts` takes for player labelling, for the
 * same reason. Nothing that renders a copy's platform may spell its own
 * string: the moment a card says "N64" where the game page says "N64 · Switch
 * Online", the shelf is quietly claiming a cartridge that is not there.
 *
 * ## Why this is not a platform slug
 *
 * Switch Online is not a console. Ocarina of Time is an N64 game however you
 * play it, and `platform` stays `n64` so the catalog link, the release year,
 * the era filter, the series entry and IGDB's platform matching all keep
 * working with no special case anywhere.
 *
 * An `nso-n64` slug was the obvious alternative and it costs real
 * correctness. `platformByIgdbId` is a linear search over `PLATFORMS` for a
 * matching `igdbId`, so a second entry carrying IGDB's id 4 would shadow
 * `n64` depending on array order — a silent catalog-matching bug — and giving
 * it a made-up id breaks matching outright. It is also one new slug per
 * service tier, each needing an era `year` and its own aliases, each splitting
 * the shelf's platform facet into two rows for one console.
 *
 * And it would be dishonest in a way a column is not: an NSO game stops being
 * playable when the subscription lapses. A property of the copy can say that.
 * A console cannot.
 */

/** Every way a copy can be had. `physical` is the default and always will be — this is a shelf. */
export const FORMATS = ["physical", "nso"] as const;
export type Format = (typeof FORMATS)[number];

export const DEFAULT_FORMAT: Format = "physical";

/**
 * What each format is called, in full and on a chip.
 *
 * `physical` has **no words at all**: a shelf of cartridges that labelled
 * every one of them "Physical" would be spending its most valuable pixels
 * repeating the premise. The label exists to mark the exception.
 */
const LABELS: Record<Format, { long: string; short: string | null }> = {
  physical: { long: "Physical", short: null },
  nso: { long: "Switch Online", short: "NSO" },
};

/** Free text from a spreadsheet, a CSV column or an agent → a format, or null. */
export function resolveFormat(input: string | null | undefined): Format | null {
  if (!input) return null;
  const key = input.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!key) return null;
  if (["physical", "cart", "cartridge", "disc", "boxed", "owned"].includes(key)) return "physical";
  if (["nso", "switch online", "nintendo switch online", "online", "nso expansion pack", "switch online expansion pack", "virtual console", "emulated"].includes(key)) return "nso";
  return null;
}

export function isFormat(v: unknown): v is Format {
  return typeof v === "string" && (FORMATS as readonly string[]).includes(v);
}

/** A stored value that may predate this column, or have been hand-edited, read back safely. */
export function storedFormat(v: string | null | undefined): Format {
  return isFormat(v) ? v : DEFAULT_FORMAT;
}

/**
 * A copy's platform in full: `N64`, or `N64 · Switch Online`.
 *
 * Used wherever there is a line to spend — the game page, `/playing`'s
 * caption, the filter sheet. The console comes first because that is what the
 * game *is*; the format qualifies it.
 */
export function copyLabel(platform: string, format: string | null | undefined): string {
  const f = storedFormat(format);
  const suffix = LABELS[f].long;
  return f === DEFAULT_FORMAT ? platformLabel(platform) : `${platformLabel(platform)} · ${suffix}`;
}

/**
 * The same for a chip with no room for it: `N64`, or `N64 · NSO`.
 *
 * Built from `LABELS[f].short` rather than by abbreviating `copyLabel`, so a
 * format whose short form is not a prefix of its long one cannot come out
 * wrong.
 */
export function copyShort(platform: string, format: string | null | undefined): string {
  const f = storedFormat(format);
  const short = LABELS[f].short;
  return short ? `${platformLabel(platform)} · ${short}` : platformLabel(platform);
}

/**
 * **The shelf filter's key for one platform-and-format pair**: `n64` for a
 * cartridge, `n64.nso` for the Switch Online copy.
 *
 * The filter sheet lists those as two rows, which is the whole point — a
 * physical N64 shelf that silently included games with no cartridge behind
 * them would be the lie this column exists to prevent.
 *
 * Physical deliberately keeps the **bare slug**, so every `?platform=nes` link
 * ever saved or shared still parses and still means what it meant. The filter
 * *values* are a compatibility surface exactly like `mode=coop|versus|together`
 * (see `src/lib/filters.ts`); a scheme that renamed the common case to
 * `nes.physical` would have broken all of them to spare this one `if`.
 */
export function copyKey(platform: string, format: string | null | undefined): string {
  const f = storedFormat(format);
  return f === DEFAULT_FORMAT ? platform : `${platform}.${f}`;
}

/**
 * **One chip for every copy of a game**, grouped by console:
 * `NES · SNES`, `N64 · NSO`, `N64 +NSO`.
 *
 * `groupShelf` collapses one game's copies into a single shelf entry, so the
 * card's chip has always been a list. Joining `copyShort` per copy was right
 * until a console could hold two copies, at which point a cartridge and a
 * Switch Online copy of Super Mario 64 rendered as **"N64 · N64 · NSO"** — a
 * stutter that reads as three systems.
 *
 * So the console is named once, and what is said after it is which formats
 * sit behind it:
 *
 * ```
 * cartridge only            N64
 * Switch Online only        N64 · NSO
 * both                      N64 +NSO
 * ```
 *
 * The two-copy case earns its own separator rather than collapsing into
 * either neighbour. `N64` alone would hide the subscription copy; `N64 · NSO`
 * would hide the cartridge — and hiding a cartridge you own is the milder
 * error but still a wrong answer to "what is on my shelf". `+` reads as the
 * addition it is.
 *
 * Order is the caller's: `groupShelf` sorts copies by console era, and this
 * keeps first-seen order so the oldest system still leads.
 */
export function copiesShort(copies: { platform: string; format: string }[]): string {
  const byConsole = new Map<string, Set<Format>>();
  for (const c of copies) {
    const set = byConsole.get(c.platform) ?? new Set<Format>();
    set.add(storedFormat(c.format));
    byConsole.set(c.platform, set);
  }
  return [...byConsole]
    .map(([platform, formats]) => {
      const extra = [...formats].filter((f) => f !== DEFAULT_FORMAT).map((f) => LABELS[f].short ?? LABELS[f].long);
      if (!extra.length) return platformLabel(platform);
      // Both: the console is there on its own account, and the service is an
      // addition to it. Only the service: it qualifies the console instead.
      return formats.has(DEFAULT_FORMAT) ? `${platformLabel(platform)} +${extra.join(" +")}` : `${platformLabel(platform)} · ${extra.join(" · ")}`;
    })
    .join(" · ");
}
