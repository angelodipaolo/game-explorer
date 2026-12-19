# Hosting Game Explorer

Game Explorer runs on the Mac mini under `mini`, the shared tool that hosts every
personal app there. The standard, and the reasons behind it, are in the
`mini-app` skill (`~/projects/mini-apps`). This app's settings are in
`mini.json`.

| To | Run on the mini |
| --- | --- |
| Ship | push to `main`; it is live within 5 minutes. Now: `mini deploy game-explorer` |
| See what happened | `mini status`, `mini logs game-explorer` |
| Check it is safe and backed up | `mini doctor game-explorer` |
| Undo a bad release | `mini rollback game-explorer`, then revert the commit on `main` |
| Back up, or restore | `mini backup game-explorer`, `mini restore game-explorer <archive>` |

Nothing is served from a checkout. Each release is built in its own folder, then
tried on a spare port against a copy of the data before it replaces the old one.

- Settings and secrets: `~/apps/game-explorer/env`
- Live data: `~/apps/game-explorer/data/` (`games.db`, `maps/`, `journal/`, `manuals/`, `music/`)
- Backups: `~/apps-backups/game-explorer/`, nightly and before every deploy
- Address: the Cloudflare tunnel in `~/.cloudflared/config.yml`, which forwards
  to this machine only. The app does not listen on the local network.

## What strangers can see

The collection is public to read, on purpose, including journal entries, photos,
notes and play dates. Only changes need the owner. Do not put anything there you
would mind a stranger reading.

## Sign-in

`OWNER_PASSWORD`, `AUTH_SECRET` and `API_TOKENS` (`name:token` pairs) are in
`~/apps/game-explorer/env`. Remove a pair to revoke one client, or change
`AUTH_SECRET` to sign every browser out, then `mini deploy game-explorer --force`.
