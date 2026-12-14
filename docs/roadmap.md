# DiscordQuest website delivery plan

The [GitHub milestones](https://github.com/Sherchi/DiscordQuest/milestones) track the [website requirements](website.md). The first end-to-end test is a character created in Discord appearing on its owner's dashboard.

## 1. Workspace and game storage

| Issue | Acceptance check |
| --- | --- |
| [#1 Separate apps and shared packages with npm workspaces](https://github.com/Sherchi/DiscordQuest/issues/1) | Start apps together or individually. Existing game tests and type checks pass. |
| [#2 Isolate development configuration](https://github.com/Sherchi/DiscordQuest/issues/2) | Local startup rejects missing settings and uses a separate Discord application and database. |
| [#3 Add PostgreSQL schema and Drizzle migrations](https://github.com/Sherchi/DiscordQuest/issues/3) | An empty database initializes without touching JSON saves. Each player can have at most one character per guild. |
| [#4 Implement guild transactions](https://github.com/Sherchi/DiscordQuest/issues/4) | Concurrent updates preserve progress exactly once. A failed update leaves the last committed state intact. |

## 2. First playable path

| Issue | Acceptance check |
| --- | --- |
| [#5 Expose game services through NestJS](https://github.com/Sherchi/DiscordQuest/issues/5) | Authenticate bot requests, validate inputs with Zod and keep gameplay actions unavailable to browsers. |
| [#6 Connect Discord commands to the API](https://github.com/Sherchi/DiscordQuest/issues/6) | All existing commands work through the API. Restarting the bot preserves game state. |
| [#7 Add Discord login and sessions](https://github.com/Sherchi/DiscordQuest/issues/7) | Login, logout and 30-day expiry work. Server membership gates access independently of the session. |
| [#8 Show a character and guild on one page](https://github.com/Sherchi/DiscordQuest/issues/8) | Create a character through Discord, sign in and see its progress beside the shared quest. Another player cannot retrieve its private details. |

## 3. Membership and retention

| Issue | Acceptance check |
| --- | --- |
| [#9 Handle departures and reconcile membership](https://github.com/Sherchi/DiscordQuest/issues/9) | Confirmed exits delete only the affected character, preserve guild totals and revoke access. API failures never trigger deletion. |
| [#10 Suspend and restore guilds](https://github.com/Sherchi/DiscordQuest/issues/10) | Test removal, return before 30 days and expiry at 30 days. Suspended time earns no progress. |
| [#11 Build server selection and onboarding](https://github.com/Sherchi/DiscordQuest/issues/11) | Players can switch servers, view eligible guilds without a character and find the Discord creation instructions. |

## 4. Live dashboard

| Issue | Acceptance check |
| --- | --- |
| [#12 Schedule active guilds and stream updates](https://github.com/Sherchi/DiscordQuest/issues/12) | Multiple viewers share one simulation tick. The final disconnect stops the timer. Reconnecting catches up without duplicate credit. |
| [#13 Enforce live access changes](https://github.com/Sherchi/DiscordQuest/issues/13) | Logout, session expiry, departure and guild suspension stop protected updates. Each viewer receives only permitted data. |
| [#14 Complete character and guild panels](https://github.com/Sherchi/DiscordQuest/issues/14) | Cover the bot views, rankings and personal impact. Handle empty guilds and zero total contribution. |
| [#15 Add responsive layouts and theme presets](https://github.com/Sherchi/DiscordQuest/issues/15) | Desktop panels scroll independently, mobile panels stack and browser preferences survive reloads. |
| [#16 Publish the homepage in the web app](https://github.com/Sherchi/DiscordQuest/issues/16) | Visitors can preview the game, sign in and invite the bot without seeing private game data. |

## 5. Release readiness

| Issue | Acceptance check |
| --- | --- |
| [#17 Exercise the full flow in Playwright](https://github.com/Sherchi/DiscordQuest/issues/17) | Test desktop and mobile, server switching, privacy, session expiry and reconnects. Measure the two-second interval under concurrent viewing. |
| [#18 Prepare manual deployment and maintenance](https://github.com/Sherchi/DiscordQuest/issues/18) | Verify Compose startup, independent restarts, same-domain API routing, streaming and catch-up after maintenance. |
| [#19 Automate backups and rehearse restoration](https://github.com/Sherchi/DiscordQuest/issues/19) | Verify daily backups and seven-day retention. Restore into an isolated database and check guild and character progress. |
