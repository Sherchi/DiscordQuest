# DiscordQuest website

## First release

Visitors can learn how the game works, preview the experience and invite the bot from a public homepage.

Players sign in with Discord and see their characters across servers in one personal overview. Request only identity and server membership information. Do not collect email addresses. A persistent server switcher lets players move between guilds.

Only the owner can view detailed character information. Current Discord server members can view that server's guild dashboard and contribution leaderboard.

Open dashboards update automatically. Players use Discord for actions such as creating characters and starting upgrades. Viewing progress can still advance the simulation.

The bot and website must support independent deployments and restarts.

## One dashboard per selected server

Show character and guild information together on one page. Follow the information density of Progress Quest with simple modern controls, compact lists and readable progress bars. Leave character artwork out of the first release.

Cover the bot's existing views on that page.

- Character details include identity, level, stats, HP and MP limits, experience, activity, gold, equipment, inventory and load, spells, story and personal quests.
- Guild details include level, member count, shared quest progress and estimated completion time, completed quest count, contribution rate and lifetime total, upgrade projects, members and rankings.

On desktop, fit the main dashboard within one screen and let long lists scroll independently. On mobile, stack the same panels vertically and let the page scroll.

Show the current task description and a live progress bar. Omit a separate event feed. Show the player's contribution total, hourly rate, rank and share of the combined contribution of current members.

Offer a few preset wallpapers and color themes, saving preferences in the browser. An XP-style landscape behind lightly tinted, semi-opaque panels is one possible visual treatment. Text and progress bars should stay legible over the background.

## Membership and onboarding

Players without a character see instructions to run `/create` in Discord. They can follow a link to the server or invite the bot to an eligible server.

Current server members can view the guild dashboard and leaderboard even without a character.

When a player leaves, is kicked or is banned, revoke access for that server and permanently delete that guild's character. Remove the character from rankings and future contributions. Preserve earned guild progress and lifetime totals. Characters in other guilds remain unaffected. Returning players start over with `/create`.

Reconcile membership after downtime and periodically. Require confirmed departures before deletion. Temporary Discord errors must never trigger deletion.

When the bot is removed, suspend that guild's dashboard and progression for up to 30 days. Restore the guild and its remaining characters if the bot returns within that window. Exclude suspended time from catch-up. Permanently delete the guild and its characters when the window expires.

## Architecture and operations

Keep the bot, API and website in one TypeScript repository using npm workspaces. Deploy them independently. The API owns the game simulation and PostgreSQL storage.

Advance guilds periodically while their dashboards have viewers. Catch up elapsed time on demand for inactive guilds. The browser animates progress between authoritative updates.

The project owner operates one public service that other server owners can invite. Keep costs close to zero and exclude third-party self-hosting support from scope. Reserve administration privileges for the project owner. Defer the administration dashboard until after the first release.

Start with an empty PostgreSQL database. Leave the existing JSON saves untouched as a backup and skip the import utility.

## Technology and testing

- Build the dashboard in React with Vite. Use Tailwind CSS and CSS variables for themes.
- Build the API in NestJS and validate request data with Zod. Keep game rules in the existing TypeScript simulation.
- Use Drizzle for PostgreSQL queries and migrations. See [game state storage](adr/0005-game-state-storage.md).
- Use Discord OAuth2 and PostgreSQL-backed sessions with a 30-day lifetime. Use secure, HTTP-only cookies and allow manual logout. Check guild access independently of session lifetime.
- Stream updates using Server-Sent Events. Start with a configurable two-second interval and tune it after measuring performance. Simulate each watched guild once per interval, then send each viewer only the information they may see.
- Keep the Node.js test runner for backend and game logic. Use Playwright for dashboard rendering, live updates, server switching, mobile layouts, permissions and session expiry.

## Development and deployment

Develop locally first. Support `npm run dev` for all three apps and `npm run dev:web`, `npm run dev:api` and `npm run dev:bot` for individual apps. Separate development and production Discord applications, tokens, OAuth credentials, session secrets, databases and environment settings.

Deploy manually to a small cloud VPS with Docker Compose. Run the web app, NestJS API, bot and PostgreSQL as separate services. Serve the website and API on one custom domain, routing `/api` to NestJS. Keep changes local until publication is explicitly authorized.

Back up PostgreSQL daily, retain seven days of backups and periodically test restoration. A maintenance flag pauses commands and displays a website notice. Catch up elapsed game time when maintenance ends. Guild suspension still excludes suspended time.

See the [proposed delivery plan](roadmap.md).

## Scope assumption

Historical charts and event timelines are deferred. Current progress and lifetime totals remain in scope.
