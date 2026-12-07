# DiscordQuest

A Progress Quest-inspired idle RPG built with TypeScript and Discord. Each Discord
server is a guild, and each player owns one character per server, identified by
`(guildId, userId)`. Characters gain experience, equipment, spells, and personal
quest progress automatically.

The target game adds shared guild quests and upgrades while keeping Discord as
the main interface. Players do not need daily check-ins or an energy allowance.
An authenticated web dashboard is an optional way to view progress.

## Project status

The UML describes the first complete build. This repository already contains the
character engine and an initial Discord adapter; shared guild progression is
still planned.

| Area | Current state |
| --- | --- |
| Character creation, personal progression, and independent seeded RNG | Implemented |
| Per-server/user ownership and JSON save/load | Implemented |
| Discord `/create`, race/class autocomplete, and `/character` embeds | Implemented |
| Two-player console verification and automated tests | Implemented |
| Shared guild quests, renown, upgrades, and guild commands | Planned |
| Transactional storage, shared progression coordinator, and scheduler | Planned |
| Discord login and read-only web dashboard | Optional, planned |

There is a known character-creation validation issue in the current prototype;
see [Development checks](#development-checks) before trying a live creation test.

## Run the current prototype

Use **Node.js 24.17.0 or later**, as required by `package.json`.

```sh
npm ci
```

### Configure Discord

1. Create an application in the
   [Discord Developer Portal](https://discord.com/developers/applications).
2. Under **Bot**, generate or copy the bot token.
3. Enable **Guild Install** with the `bot` and `applications.commands` scopes.
   Grant **View Channels**, **Send Messages**, and **Embed Links** in the test
   channel.
4. Use the application's installation link to add it to your test server.
5. Create a file named `.env` in the project root:

```dotenv
DISCORD_TOKEN=your_bot_token
DISCORDQUEST_SAVE_DIR=saves/discord
```

`DISCORD_TOKEN` is required. `DISCORDQUEST_SAVE_DIR` is optional and defaults to
`saves/discord`. Environment files and saves are excluded from Git.

The bot connects through the Discord Gateway using only the Guilds intent.
Leave the **Interactions Endpoint URL** unset. This build does not require a
public HTTP server, a tunnel, privileged Message Content or Server Members
intents, or an OAuth client secret.

### Start the bot

```sh
npm run bot
```

Wait for:

```text
Discord bot ready; command registration completed.
```

Startup registers the two commands through the logged-in application's ID.
Registration upserts each application-level command, preserving unrelated
definitions. Commands are available in server channels wherever the app is
installed; start with a private test server.

| Current command | Behavior |
| --- | --- |
| `/create name:<name> race:<race> class:<class>` | Creates the caller's character in this server. Race and class offer autocomplete; duplicate creation preserves the existing save. |
| `/character` | Catches up the caller's saved character and posts a public snapshot of stats, equipment, spells, inventory, activity, personal quest, and plot progress. |

Server and user IDs come from the Discord interaction. Commands do not accept
an owner ID and cannot be used in direct messages. Character sheets are
snapshots; use `/character` again to refresh them.

Ctrl+C stops new interaction handling and waits for in-flight requests before
disconnecting. Run one bot process for a given save directory.

### Run the console verification

```sh
npm start
```

The console program runs a two-player check once and exits. It creates Darwin
and Mira when their dedicated saves are missing, then checks duplicate
protection, independent player state, retained identities, and exact elapsed-time
catch-up without double credit. Successes print `[PASS]`; failures print
`[FAIL]` and set a nonzero exit code.

Run it again after a pause to check restart catch-up. Existing characters are
kept between runs. Player IDs and creation options are in `main.ts`.

```sh
npm start -- --save-dir saves/another-two-player-check
npm start -- --help
```

For automatic reruns after source edits:

```sh
npm run dev
```

This watches the console program. Use `npm run bot` for Discord.

## Current persistence and idle time

| Entry point | Default save location |
| --- | --- |
| Discord bot | `saves/discord/<server-id>/<user-id>.json` |
| Console verification | `saves/two-player-check/test-server/<player-id>.json` |

Each save wraps the original character state with `schemaVersion: 1` and
`lastSimulatedAtMs`. The character also retains its own RNG state, so resuming
or interleaving players preserves independent simulation results.

Today, `getPlayerCharacter` loads the save, advances only the elapsed time since
its saved cursor, and persists the result. Time while the bot is stopped is
processed on the next retrieval. A backwards clock adjustment does not rewind
the cursor. There is no background scheduler yet.

`SaveLoad.ts` validates snapshots, writes to a temporary file, and renames it
into place. Missing files return `null`; malformed saves and unsupported
versions are reported and preserved. The in-memory operation queue protects
updates within one Node process. The planned guild transaction layer replaces
this per-character storage path when shared progression is added.

## Target architecture from the UML

All backend services run in one Node application. Discord and the optional web
API call the same application services. A shared progression coordinator owns
catch-up and persistence for a whole guild.

The following diagram shows the **target dependencies**, including modules that
are not implemented yet:

```mermaid
flowchart TD
    Bot["Discord adapter"] --> Character["CharacterService"]
    Bot --> Guild["GuildService"]
    Api["Optional web API and auth"] --> Character
    Api --> Guild
    Character --> Coordinator["ProgressionService"]
    Guild --> Coordinator
    Scheduler["Shared scheduler"] --> Coordinator
    Coordinator --> Personal["Progression.ts"]
    Coordinator --> Shared["GuildProgression.ts"]
    Coordinator --> Repository["GameRepository"]
    Repository --> Database["Database"]
    Repository --> Codec["StateCodec"]
```

### Module responsibilities

Paths below follow the UML. **Extend** means the file already exists but its
full target contract is not implemented.

| Module | Status | Responsibility |
| --- | --- | --- |
| `main.ts` | Extend | Construct dependencies, start components once, and drain work before closing them. The console check remains available. |
| `config.ts` | Extend | Parse typed settings once. Currently contains bot and save-directory settings; database, simulation, scheduler, and web settings come later. |
| `game/CharacterState.ts` | Extend | Character/save types; add ownership and contribution wrappers without changing the engine's original state shape. |
| `game/GameData.ts` | Extend | Shared content and race/class lookups; add guild quest and upgrade catalogs. |
| `game/Random.ts` | Existing | Independent reproducible random streams with saved state. |
| `game/CreateCharacter.ts` | Existing | Seeded character generation using the original rules. |
| `game/Progression.ts` | Extend | Personal simulation and its internal `ProgressionEngine`; add next-boundary and immediate-transition APIs. |
| `game/CharacterService.ts` | Refactor | Preserve `createPlayerCharacter` and `getPlayerCharacter`; bind them through `createCharacterService(deps)` to the shared coordinator. |
| `game/GuildState.ts` | Planned | Guild state, quest/upgrade definitions, ownership summaries, snapshots, and update contracts. Types only. |
| `game/GuildProgression.ts` | Planned | Pure guild rules: contribution, quest completion, successor selection, rewards, and upgrades. |
| `game/GuildService.ts` | Planned | `getGuild`, `setGoal`, and `buyUpgrade`, with server-derived management authorization. |
| `game/ProgressionService.ts` | Planned | `withCurrentGuild` for current-state actions and `catchUpGuild` for bounded background updates. |
| `game/Errors.ts` | Planned | Shared expected error codes through `GameError` and `InvalidSaveError`. |
| `storage/Database.ts` | Planned | Wrap a transactional database driver and apply versioned schema migrations. |
| `storage/GameRepository.ts` | Planned | Serialize guild updates, load/save complete snapshots, and page guild IDs for the scheduler. |
| `storage/StateCodec.ts` | Planned refactor | Reuse the existing runtime validator for character and guild encoding/decoding. |
| `game/SaveLoad.ts` | Existing; adapt | Keep legacy JSON saves working through the shared codec; re-export validation/error names for compatibility. |
| `bot/Bot.ts` | Extend | Client lifecycle and interaction routing; add guild-access methods for future authorization. |
| `bot/Commands.ts` | Extend | Translate commands into service calls; add guild commands and management checks. |
| `bot/Views.ts` | Extend | Format snapshots and expected errors; add the guild embed. |
| `jobs/Scheduler.ts` | Planned | One non-overlapping loop that advances every guild fairly in bounded batches. |
| `web/Auth.ts`, `web/Api.ts` | Optional | Discord login, server-side sessions/access checks, authenticated snapshots, and dashboard assets. |
| `web/Dashboard.ts`, `web/WebTypes.ts` | Optional | Browser display and safe shared JSON types. |
| `tests/` | Existing; extend | Deterministic fixtures, temporary storage, and coverage for each subsystem. |
| `reference/` | Existing | Upstream source for consultation; excluded from the new runtime. |

The UML's service factories run once during setup and return their operation
objects. The current character operations are standalone functions bound to a
save directory in `main.ts`. Their per-file path and lock helpers will be
replaced by repository transactions in the final path.

Most UML boxes represent files or type contracts. They do not each require a
class or another service. `CharacterState.ts`, `GuildState.ts`, and
`WebTypes.ts` contain data types; the personal engine remains an internal class
inside `Progression.ts`.

### Shared update contract

The planned coordinator must keep character and guild progress consistent:

1. Capture a fixed target time for the request. Serialize the guild update
   through `GameRepository`, including first-time guild initialization.
2. Load every registered character, including members who have never viewed
   their character. Advance the guild and its members together.
3. Split elapsed time at character activity, guild quest, and target-time
   boundaries. Calculate contribution from levels and bonuses at each interval's
   start. Settle immediate transitions without inventing elapsed time.
4. Advance characters to the interval end, apply guild work and rewards, and
   let changed levels or upgrades affect the next interval. Contribution comes
   directly from time and rates; a capped display log never determines credit.
5. Once catch-up reaches the target, run any create, goal, or upgrade action
   against the current snapshot. The action only mutates that snapshot.
   Commit guild/member cursors, RNG states, and mutations together before
   sending Discord or HTTP replies.
6. For large backlogs, commit bounded chunks and report the actual committed
   cursor. If a request cannot finish, return retryable `UPDATING` after the
   partial commit. Never apply an action to stale state, lose remaining time,
   or roll back a chunk that should have been retained.

Database uniqueness must enforce one character per `(guildId, userId)`.
Transactions must serialize competing updates as well as commit their changes
atomically. One transactional datastore serves all guilds; there is no process
or database per server.

### Planned guild behavior and commands

A guild has one active shared quest. Completion grants passive renown and
starts a successor automatically, carrying surplus work forward. Selecting a
preferred next quest keeps progress on the active quest.

`contributionRate(character, guild)` isolates the balance policy. An initial
flat rate is acceptable; stronger-character contribution can be tuned later.
Initial upgrades affect guild progression or contribution. The existing
personal combat/equipment rules and 1.1 level-growth curve are retained.

| Planned command | Behavior |
| --- | --- |
| `/guild` | Show guild level, active/preferred quest, renown, upgrades, and member contributions. |
| `/goal` | Select a preferred next quest after catch-up; requires server-derived guild-management permission. |
| `/upgrade` | Buy a guild upgrade with passively earned renown after catch-up; requires the same permission. |

These commands are not registered in the current build. The bot derives
membership and permissions on the server before calling the guild service.

### Optional dashboard

The dashboard comes after the bot experience. Discord OAuth and server-side
sessions limit access to eligible servers where the bot is installed. Character
ownership comes from the session; membership and permissions are checked on the
server.

The first dashboard is read-only for game actions. Viewing a snapshot can
settle idle progress on the server, but creation, goals, and upgrades remain
Discord actions. The browser may animate the current task up to its saved
boundary; new tasks, rewards, and RNG outcomes come from fresh server snapshots.
Only safe response types enter the browser bundle.

## Build sequence

- [x] Character engine, seeded RNG, and validated JSON persistence.
- [x] Per-player create/get operations, console verification, and initial Discord adapter.
- [ ] Resolve the current creation validation issue and add dedicated `CharacterService.test.ts` coverage.
- [ ] Define `GuildState` and pure `GuildProgression` rules with a simple contribution policy.
- [ ] Extract `StateCodec`; implement `Database`, migrations, and `GameRepository` against temporary real storage.
- [ ] Implement `ProgressionService` and adapt character operations to its transactions.
- [ ] Add `GuildService`, guild commands/views, and the single shared scheduler.
- [ ] Add optional authentication, API, and dashboard modules.

## Development checks

```sh
npm run typecheck
npm test
```

Type checking does not emit JavaScript. Tests use deterministic fixtures and
temporary directories, separate from normal saves. Discord lifecycle tests mock
login, registration, and disconnect; they do not require a token or a network
connection.

**Known prototype issue:** `createPlayerCharacter` currently throws when
`listRaces().includes(options.race)` is true, rejecting valid races such as
Land Squid. This affects `/create`, the console check, and creation-dependent
integration tests. The condition must reject unknown races instead.

Current suites cover personal simulation, JSON validation/save-load,
console restart/error behavior, command handling, views, and bot lifecycle.
The UML adds dedicated character-service, guild-rule/service, coordinator,
repository, codec, scheduler, command, and optional web tests. Key checks include:

- Batch versus incremental simulation and independent RNG after resume.
- Unviewed member credit, chronological rate changes, and no double credit from concurrent requests.
- Unique ownership, first-guild serialization, atomic rollback, and chunked restart recovery.
- Automatic successor quests, retained active quest progress, and authoritative upgrade costs.
- Fair scheduler batches, isolated guild failures, and orderly shutdown.
- Server-derived command ownership/permissions and authenticated dashboard access.

## Attribution

Upstream Progress Quest source and data retain their copyright and permission
notices in the relevant files.

Official references:
[application commands](https://docs.discord.com/developers/interactions/application-commands),
[bot setup](https://docs.discord.com/developers/quick-start/getting-started),
[discord.js](https://discord.js.org/docs/packages/discord.js/14).
