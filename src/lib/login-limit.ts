/**
 * Ten sign-in attempts per address per 15 minutes.
 *
 * Keyed by address only, so someone guessing cannot lock the owner out from
 * their own phone. Cloudflare sets `CF-Connecting-IP` and overwrites any copy a
 * client sends, and the server listens only on this machine, so it can be
 * believed. In memory: a restart clears it, which is fine for a password that
 * is long and random.
 */
const LIMIT = 10;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, number[]>();

/** Records an attempt. False means it is over the limit and must be refused. */
export function allowLogin(headers: Headers, now: number = Date.now()): boolean {
  const ip = headers.get("cf-connecting-ip") ?? "local";
  const recent = (attempts.get(ip) ?? []).filter((at) => at > now - WINDOW_MS);
  if (recent.length >= LIMIT) return false;
  if (attempts.size > 10_000) attempts.clear();
  attempts.set(ip, [...recent, now]);
  return true;
}

export function clearLogin(headers: Headers): void {
  attempts.delete(headers.get("cf-connecting-ip") ?? "local");
}
