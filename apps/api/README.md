# Internal game API

Run `npm run db:migrate` against the development database, then `npm run dev:api`. The API listens at `http://127.0.0.1:3000`. Public `GET /api/health` reports process availability only.

Keep `/internal/bot` off public reverse proxies. The Vite proxy forwards only `/api`. Every internal request requires `Authorization: Bearer <service-token>` using `DEV_BOT_API_TOKEN` in development or `BOT_API_TOKEN` in production. Browser requests carrying Origin or Sec-Fetch-Site are rejected. The bot supplies the server and player IDs from Discord interactions. The API trusts that authenticated caller to establish player identity.

## Routes

Two additional bot-authenticated POST routes handle membership. `/internal/bot/membership/:guildId/:userId` requests verification after a removal event. `/internal/bot/membership/reconcile` schedules a scan after bot startup. Concurrent scans share one run. Neither endpoint accepts a caller's claim that a player has left.

Only a Discord member lookup returning 404 with [Unknown Member (10007)](https://docs.discord.com/developers/topics/opcodes-and-status-codes#json-json-error-codes) or a verified later join time ends a character. A missing server, rate limit, permission error or network failure leaves it intact. The transaction checks the original character's birth timestamp before removing it.

Paths below are relative to `/internal/bot/guilds/:guildId`. Use Discord IDs as decimal strings. Send JSON bodies with only the listed fields.

| Method | Relative path | Body | Result |
| --- | --- | --- | --- |
| PUT | Base path | `serverName` | Initialize once and return the guild state |
| POST | `/suspend` | None | Pause after a confirmed bot removal. Duplicate notifications preserve the deadline |
| GET | Base path | None | Current guild snapshot |
| GET | `/leaderboard` | None | Ranked contribution snapshot |
| POST | `/characters/:userId` | `name`, `race`, `class` | Created character under `character` |
| GET | `/characters/:userId` | None | `character` holds the current character or null |
| POST | `/characters/:userId/upgrades` | `upgradeId` | Guild snapshot with the selected project |

Initialize the guild first. Reads can advance the simulation. All routes share one progression service and use the PostgreSQL guild transaction lock. Repeating an active project selection preserves the project. Selecting another project returns 409.

Validation failures return 400. Missing or invalid service credentials return 401. Browser requests with valid credentials return 403. Game errors carry a stable `code` field. The client can distinguish conflicts (409), permission failures (403), pending catch-up (503) and corrupt saves (500) without receiving database or exception details.

## Browser server selection

Run `npm run db:migrate` in development before using the server switcher. Discord login requests `identify guilds` and stores server IDs, names and invite eligibility in the session. Signing in again refreshes this list. Sessions created before the migration can still list existing characters.

`GET /api/me/servers` uses the browser session to list available servers and the signed-in player's character summaries. The API verifies current membership before returning game data. Invite eligibility reflects permissions at sign-in.
