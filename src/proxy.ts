import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isOwnerRequest } from "@/lib/auth";

/**
 * The one gate in front of the whole app (GAMEEXPLOR-0002).
 *
 * Next 16's `proxy.ts` is the former `middleware.ts` — same position in the
 * request chain, Node runtime, one exported function. It runs before any route
 * is rendered, which is exactly the property this file is for: **a new
 * `/api/*` route is behind auth the moment it exists**, without its author
 * remembering anything. Nothing under `src/app/api/` should ever check
 * credentials itself, and nothing should ever be exempted from here without
 * the reason being written down next to the exemption.
 *
 * It does two jobs:
 *
 * 1. **Auth.** Every `/api/*` request needs the owner (session cookie or
 *    bearer token) except the public-image allowlist below; owner-only *pages*
 *    redirect to `/login`. Public pages are untouched — anyone with the link
 *    reads the shelf.
 * 2. **`X-Robots-Tag: noindex`** on every response, belt and braces with
 *    `robots.ts` and the `metadata.robots` in the root layout. The collection
 *    is for friends and family with the link, not for search engines.
 */

/**
 * Pages only the owner may open. They are the curation tools: everything they
 * do is a write, so a read-only visitor has nothing to look at.
 *
 * `/series/:slug/edit` (GAMEEXPLOR-0020) has to be a **pattern** rather than a
 * literal, because the slug is part of the path and every series has its own.
 * `[^/]+` and the anchored `/edit$` are what keep it from over-reaching: the
 * series page itself, `/series/:slug`, stays public — reading a series is the
 * whole point of the page, and the "Edit" control on it is drawn from the
 * server-derived `canEdit`, never from this list. `/series/new` keeps its own
 * literal above; `[^/]+` would match "new" only for `/series/new/edit`, which
 * is not a route.
 *
 * `/playing` is deliberately **not** here — it is a view of the collection, and
 * it renders its lists read-only for a visitor (`Viewer.canEdit`).
 */
const OWNER_PAGES = [/^\/import(\/|$)/, /^\/series\/new$/, /^\/series\/[^/]+\/edit$/];

/**
 * Whether this path is one of them. Exported for `src/lib/auth.test.ts`, which
 * is where the rule is pinned down: the difference between a public page and a
 * curation tool is one regex, and getting it wrong in either direction — a
 * public page behind a login, a write surface in front of one — is silent.
 */
export function isOwnerPage(pathname: string): boolean {
  return OWNER_PAGES.some((r) => r.test(pathname));
}

/**
 * The API allowlist — the *only* exemptions from auth, and every one of them is
 * something a public page is literally made of: its pixels, and now its sound.
 *
 * - `/api/auth/*`: the login and logout endpoints. A gate you must already be
 *   through to reach makes signing in impossible.
 * - `/api/img/*`: every cover and screenshot on the shelf, home, flip and game
 *   pages goes through this route (GAMEEXPLOR-0007's disk cache). Gating it
 *   would serve a public site of blank rectangles — the opposite of the point
 *   of hosting this. It is read-only by construction: the route file exports
 *   `GET` and nothing else.
 * - `GET` (and `HEAD`, which Next answers with the same handler minus the
 *   body) on a map image, a journal photo and a manual page scan: the same
 *   argument, for the `<img>` tags on the game, map and manual pages. **Only
 *   those two verbs.** `PUT /api/maps/:id/image` writes bytes to disk and stays
 *   behind auth, as do the JSON routes that list or describe any of these.
 *   The `:id` in those three is attacker-chosen and reaches a file path, which
 *   is why `isSafeImageId` (src/lib/media/image-store.ts) refuses anything but
 *   a bare row id — a `%2F..%2F` in there used to read files off the disk.
 * - `GET`/`HEAD` on `/api/music/:trackId/audio` (GAMEEXPLOR-0025): the same
 *   argument again, for the `<audio>` element the root layout mounts. A public
 *   game page that plays no music for a visitor would be a login prompt hidden
 *   inside a background sound. Writes stay behind auth — `PUT` on this exact
 *   path uploads an MP3 and is not exempt, because the exemption is by verb,
 *   not by route. The `:trackId` reaches a file path, so it goes through the
 *   same `isSafeMediaId` allowlist as the image routes and the resolved file is
 *   re-checked against `data/music/` (src/lib/media/file-store.ts).
 * - `GET`/`HEAD` on `/api/games/:id/music`, and *only* that one subpath of
 *   `/api/games/*`: the list of track ids and titles for one copy. This one
 *   needs its own justification, because unlike the map and manual pages —
 *   server components that receive their data as props — the player is a client
 *   component mounted in the root layout, so it has no server render to be
 *   handed anything by; it can only fetch. What it discloses is one game's
 *   track ids and titles, for a game page that same visitor can already read,
 *   and nothing about the disk. Every other `/api/games/:id/*` route (facts,
 *   maps, manuals, journal, sessions) stays behind auth, and so does `POST`
 *   here.
 *
 * One thing to know before adding an exemption: these patterns are matched
 * against `nextUrl.pathname`, which is **not** percent-decoded. `[^/]+`
 * therefore matches an encoded slash, so `/api/games/..%2F..%2Ftags/music` is
 * public — it answers `{"tracks":[]}` because the decoded value reaches only a
 * Prisma `where` and never a path, and `/api/tags` itself still needs the
 * owner. That is fine for a route whose id is only ever a database lookup; it
 * would not be fine for one that lets a segment reach a filesystem, a redirect,
 * or another service. Match on the shape of the route, and never assume the
 * segment you captured is a single decoded path component.
 *
 * Every other `/api/*` request — including GETs like `/api/tags`,
 * `/api/codes/gaps` and `/api/enrichment/gaps` — needs the owner: those are
 * agent-facing endpoints that enumerate the collection, not page data.
 */
function isPublicApi(pathname: string, method: string): boolean {
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/api/img/")) return true;
  if (method !== "GET" && method !== "HEAD") return false;
  return /^\/api\/maps\/[^/]+\/image$/.test(pathname) || /^\/api\/journal\/[^/]+\/image$/.test(pathname) || /^\/api\/manual-pages\/[^/]+\/image$/.test(pathname) || /^\/api\/music\/[^/]+\/audio$/.test(pathname) || /^\/api\/games\/[^/]+\/music$/.test(pathname);
}

async function gate(request: NextRequest, pathname: string): Promise<NextResponse> {
  if (isCrossOriginWrite(request)) return NextResponse.json({ error: "Cross-origin writes are not allowed", code: "cross_origin" }, { status: 403 });
  const isApi = pathname.startsWith("/api/");
  const ownerPage = isOwnerPage(pathname);
  // Nothing here uses Next's image optimizer, which decodes pictures on demand
  // for whoever asks, so the public does not get it.
  if (pathname === "/_next/image" && !(await isOwnerRequest(request))) return new NextResponse(null, { status: 404 });
  if (!isApi && !ownerPage) return NextResponse.next();
  if (isApi && isPublicApi(pathname, request.method)) return NextResponse.next();
  if (await isOwnerRequest(request)) return NextResponse.next();

  // An agent gets a machine-readable 401 (the skills are told to stop on one);
  // a browser opening a curation page gets sent somewhere it can do something.
  if (isApi) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // Absolute, from `nextUrl` — a relative `Location` is not an option here,
  // Next parses this one as a URL and 500s on a path. `nextUrl` carries the
  // `Host` the client asked for, so this stays on the tunnel's domain; the
  // scheme is `http` because `cloudflared` forwards over http, and Cloudflare's
  // "Always use HTTPS" turns that hop back into https at the edge.
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

/**
 * Sent on every response. Inline scripts stay allowed because Next.js streams
 * its page data in them; everything else is same-origin, so a planted script
 * could not send anything out. Left off in development, where Next needs eval.
 */
const SECURITY_HEADERS: Record<string, string> = {
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
  ...(process.env.NODE_ENV === "development"
    ? {}
    : {
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      }),
};

/**
 * True for a write a browser sent from some other origin. SameSite=Lax counts
 * every *.angelodipaolo.com app as the same site, so without this a hole in one
 * app could write to this one with the owner's cookie. Agents and scripts send
 * no such header and are unaffected.
 */
function isCrossOriginWrite(request: NextRequest): boolean {
  const from = request.headers.get("sec-fetch-site");
  return !["GET", "HEAD", "OPTIONS"].includes(request.method) && from !== null && from !== "same-origin" && from !== "none";
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const response = await gate(request, request.nextUrl.pathname);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

export const config = {
  // Everything except build output, so the `noindex` header rides on every
  // page and API response rather than only the guarded ones.
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
