# Preface

This is mainly a project for me to derust my coding skills and to try out different tech that has been developed while I was doing my masters. A lot of talk about agents, workflows, etc. and I wanted to see how it was while still trying to code on my own as well.

Currently Experimenting with: Pydantic and Python for Achievement Tracking

# DiscordQuest

DiscordQuest is an idle RPG bot for Discord and a homage to [Progress Quest](https://progressquest.com/). Create a character, choose a race and class, and let the adventure take care of itself.

The goal is simple: check in occasionally, watch the numbers grow, and get increasingly ridiculous equipment and spells. 

## The game

- **Personal adventures:** Characters automatically fight monsters, complete quests, collect loot, learn spells, and level up.
- **Idle progression:** Progress is saved and elapsed time is processed when you check back in.
- **Server guilds:** Each Discord server has its own guild, which players automatically join when they create a character.
- **Shared progress:** Characters contribute toward guild quests and upgrade projects. Their contributions grow as they develop.
- **Guild history:** Track permanent lifetime guild contribution and rank current characters on the server's contribution leaderboard.

## Bot commands

| Command | What it does right now |
| --- | --- |
| `/create` | Create your character with a name, race, and class. |
| `/character` | View your character's stats, equipment, spells, inventory, and adventures. |
| `/guild` | View the server guild, shared quest, contribution rate, projects, and members. |
| `/leaderboard` | Rank this server's characters by earned guild contribution. |
| `/upgrade` | Start a guild upgrade project. |
| `/help` | View the command guide. |

Use **◀️ Previous** and **▶️ Next** to browse information pages, and **🔄 Refresh** to see current progress.

## Local development

Use Node.js 24.17 or newer. Run `npm ci` from the repository root to install all workspaces. The development bot uses the [internal game API](apps/api/README.md) backed by PostgreSQL. The existing live command continues to use JSON saves.

| Root command | What starts |
| --- | --- |
| `npm run dev` | All three development processes |
| `npm run dev:bot` | Development bot watcher using the local API |
| `npm run preview:bot` | Offline command preview without credentials |
| `npm run check:dev` | Validate development settings without starting services |
| `npm run dev:api` | NestJS at [GET /api/health](http://127.0.0.1:3000/api/health) |
| `npm run dev:web` | React development page at [localhost:5173](http://localhost:5173) |
| `npm start` | Original two-player console check |
| `npm run bot` | Live Discord bot using `DISCORD_TOKEN` and JSON saves |
| `npm run bot:api` | Explicit live switch to the local API using `DISCORD_TOKEN` and `BOT_API_TOKEN` from the root `.env` |

### Development settings

If the root `.env.development` is missing, copy [the example](.env.example) there. Keep this file private. Shell variables override file values. Restart watchers after editing it.

1. Use a separate Discord application for development. Set `DEV_DISCORD_CLIENT_ID` to its application ID, `DEV_DISCORD_TOKEN` to its bot token and `DEV_DISCORD_CLIENT_SECRET` to its OAuth client secret. Register the example callback URL for this application.
2. Use a local PostgreSQL database with a name ending in `_dev`. Set `DEV_DATABASE_URL` without query parameters. Apply migrations separately as described below.
3. Set `DEV_SESSION_SECRET` to a unique random value of at least 32 characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
4. Run the generator again for `DEV_BOT_API_TOKEN`. Use a separate 64-character hexadecimal value for this service credential. Keep it out of the web app.
5. Run `npm run check:dev` before `npm run dev`. The check validates configuration without contacting Discord or PostgreSQL.

The development bot needs `DEV_DISCORD_TOKEN`, `DEV_DISCORD_CLIENT_ID` and `DEV_BOT_API_TOKEN`. It checks the connected application before registering commands. The API needs all example settings, including the Discord bot token for live membership checks. The web app needs no credentials and proxies `/api` to NestJS. Open `http://localhost:5173/api/auth/discord` to sign in.

Run migrations before starting the development bot. When running apps separately, start `npm run dev:api` first, then `npm run dev:bot`. Both use the same service token for requests to `http://127.0.0.1:3000`. Guild initialization, character operations, upgrades, leaderboards and refreshes go through NestJS. Help, autocomplete and navigation through previously loaded pages stay local.

**Live cutover** requires a running production API and a matching production service token. Stop the JSON bot before starting the API bot with the same Discord identity. The two stores are independent. Existing JSON characters will not appear in PostgreSQL, and API failures never redirect writes to JSON.

Production API settings use the same names without `DEV_`, an HTTPS callback and a separate database. Development never loads the live bot's `.env`. Matching development and production values are rejected when both are available in the same process. Keep secrets out of Vite variables.

The apps live in `apps/bot`, `apps/api` and `apps/web`. Shared simulation code and the current repository live in `packages/game`. Run `npm run typecheck`, `npm test` and `npm run build -w @discordquest/web` from the root to verify changes.

### PostgreSQL development database

Start a local PostgreSQL server and create an empty database such as `discordquest_dev` with a role that can create schemas and tables. Set `DEV_DATABASE_URL` in the root `.env.development` to that database. Database commands do not require Discord credentials.

- Run `npm run db:migrate` from the root to apply pending SQL migrations. Repeating this command skips previously applied migrations.
- After editing `packages/database/schema.ts`, run `npm run db:generate` and review the generated SQL and metadata in `packages/database/migrations`.
- Run `npm test` to exercise the migrations in an isolated in-memory PostgreSQL instance. Tests require no running PostgreSQL service.

The initial migration creates users, guilds, characters and sessions. Each character belongs to one user and one guild. The database computes character names and levels from the saved traits. The live bot continues using JSON files. Migrations never import or modify those files.

### Server membership

Enable **Server Members Intent** under **Bot → Privileged Gateway Intents** in the [Discord developer portal](https://discord.com/developers/applications) for each API-backed Discord application. Discord requires this intent for [member removal events](https://docs.discord.com/developers/events/gateway-events#guild-member-remove). The legacy JSON bot keeps its previous intents and save behavior.

The API checks Discord on departure notifications, at startup, after bot startup and every 15 minutes. A confirmed exit permanently removes only the character for that server. Earned guild totals stay intact. A returning player starts again with `/create`. Failed checks are retried on a later scan.

### Guild suspension

When Discord reports that the API-backed bot left a server, the guild pauses for 30 days. Temporary unavailability does not start that clock. The dashboard and simulation remain blocked until a return. Reinviting the bot before the deadline restores eligible characters and excludes the pause from their elapsed time. A failed membership lookup leaves the guild paused until initialization is retried.

At 30 days the guild expires. The API purges expired guilds and their characters during reconciliation or before initializing a returning guild. Other servers and user accounts remain intact.

### Character and guild dashboard

Sign in at `http://localhost:5173` and choose **All servers** to see your characters, find instructions for `/create` in Discord or invite the bot to a server you manage. The switcher remembers your selection in this browser for your account. Use `/?guild=all` for the overview or `/?guild=SERVER_ID` for a particular server.

If you signed in before server selection was added, choose **Connect Discord servers** on the overview to grant Discord server list access. After joining a server or changing permissions, choose **Update server list via Discord**.

The selected dashboard updates automatically every two seconds by default. Refresh reconnects the live stream. The task bar animates between updates and respects reduced motion preferences. The API checks membership and returns only your character details alongside shared guild progress. When everyone closes a guild dashboard, its timer stops. The next visit or Discord command catches up elapsed progress.

Your character panel includes attributes, equipment, spells, inventory, story and quest history. Server members see the same public ranking details as in Discord, including character name, level, race, class and contribution. Your impact percentage uses the sum of current members’ contributions and shows 0% until someone earns points. Guild lifetime totals include former members. Quest estimates use the current hourly output.

On desktop, scroll the character and guild panels independently. On phones, scroll down from your character to the guild. Use **Theme** and **Wallpaper** below the panels to mix Sky, Orchid or Midnight colors with Hills, Dusk or Aurora backgrounds. This browser remembers both choices across servers and reloads.

Run `npm run test:browser -w @discordquest/web` for desktop and mobile Playwright checks with simulated API responses. It uses Edge on Windows and Chrome elsewhere. Set `CHROME_CHANNEL` to override the browser.

## Credits

Inspired by **Progress Quest**, created by **Eric Fredricksen**, and its original absurd approach to RPG progression. DiscordQuest brings that spirit to a shared Discord guild experience.

Original Progress Quest source and data retain their copyright and permission notices in the relevant files.
