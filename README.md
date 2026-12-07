# DiscordQuest

A persistent Progress Quest character simulator with a Discord bot for character
creation and status. Both use the same creation, progression, and storage functions.

Use Node.js 24.17 or later for this build. Install dependencies:

```sh
npm ci
```

Run your own console program with automatic restarts after source edits:

```sh
npm run dev
```

Or run it without a watcher:

```sh
npm start
```

The console program runs a two-player check once and exits. It creates Darwin
and Mira when their test saves are missing, checks duplicate creation cannot
overwrite either save, and verifies that updating one player leaves the other
save untouched. Dedicated files are stored under
`saves/two-player-check/test-server/`.

Run `npm start`, let it exit, wait a minute, then run `npm start` again. The next
run loads both characters, checks their identities, and verifies exact elapsed
time catch-up. It also checks repeated retrieval does not award the same time
twice. A few new milliseconds between requests are legitimate progress.

The expected result is calculated on a clone, so the verification never grants
extra time to a saved character. Failures print `[FAIL]` and set a nonzero exit
code; successful checks print `[PASS]`.

Player IDs, names, races, and classes are in `main.ts`. Existing test characters
are kept between runs. To use a fresh independent test directory:

```sh
npm start -- --save-dir saves/another-two-player-check
```

Show the available option:

```sh
npm start -- --help
```

Run one process per save file. JSON snapshots are written to a temporary file
and renamed into place; invalid data and unsupported versions are reported
instead of being replaced with a new character. Keep saves if you want to retain
progress; they are deliberately excluded from Git.

Type checking does not generate JavaScript files:

```sh
npm run typecheck
npm test
```

The tests cover elapsed-time consistency, independent characters, save/load,
mid-activity resume, the millisecond display fix, and command-line restart/error
behavior. They use temporary directories, separate from your normal save.

## Files

- `game/CharacterState.ts`: saved character types and versioned save wrapper.
- `game/CreateCharacter.ts`: seeded initialization.
- `game/GameData.ts`: shared content tables.
- `game/Random.ts`: per-character random generator.
- `game/Progression.ts`: time-driven simulation, with no file or network access.
- `game/SaveLoad.ts`: validation and JSON snapshot storage.
- `game/CharacterService.ts`: per-player creation and idle catch-up.
- `main.ts`: the persistent two-player verification program.
- `reference/`: upstream code kept as a reference; it is not the entry point.

The current 1.1 level-growth curve is preserved. Upstream Progress Quest source
and data retain their copyright and permission notices in the relevant files.

## First Discord bot: character creation and status

The console check above stays available with `npm start`. The bot adds two
server commands using the same CharacterService:

- `/create name:<name> race:<race> class:<class>` creates your character in
  that server. Race and class inputs offer autocomplete. Existing characters
  are preserved when creation is attempted again.
- `/character` catches up and shows your current character, stats, equipment,
  spells, inventory, activity, personal quest, and plot progress.

The character sheet is a public snapshot posted in the channel where the command
is used. Run `/character` again for an updated snapshot. Idle time is processed
from saved timestamps, including time while the bot is stopped. This stage does
not introduce shared guild quests, upgrades, a scheduler, or a database.

### 1. Create and invite your application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications)
   and create an application.
2. Under General Information, copy its Application ID. Under Bot, generate/copy
   its bot token.
3. In Installation, enable Guild Install. Its install settings need the `bot`
   and `applications.commands` scopes. Grant View Channels, Send Messages, and
   Embed Links in the channel you will test in.
4. Open the provided install link and add the bot to your test server.
5. Enable Developer Mode in your Discord client's Advanced settings. Right-click
   the test server and copy its server ID.

This version connects through the Discord Gateway. Keep the Interactions
Endpoint URL unset; it does not need a public HTTP server or a tunnel. The client
requests only the Guilds intent. Message Content and Server Members privileged
intents are not needed for these commands.

### 2. Configure your local environment

Copy `.env.example` to `.env` in the project root, then fill in:

```dotenv
DISCORD_TOKEN=your_bot_token
DISCORDQUEST_SAVE_DIR=saves/discord
```

Keep the token in that local file; `.env` files are excluded from Git. The
optional directory setting defaults to
`saves/discord/<server-id>/<user-id>.json`, separate from the console check.

The Client ID (Application ID) identifies the app in its installation link.
Once connected, discord.js supplies the application ID for command registration.
The Client Secret is unused in this Gateway bot; a future dashboard OAuth flow
may use it. Neither ID nor secret is passed to `client.login`.

### 3. Validate and run

```sh
npm ci
npm run typecheck
npm test
npm run bot
```

`npm run bot` executes `main.ts --bot`, which loads configuration, binds the
character service to the save directory, calls `startBot`, and installs shutdown
hooks. `npm start` still runs the existing two-player console check. For help
without a token or `.env` file, run `node --import tsx main.ts --help`.

Following the UML, `onReady` calls `registerCommands(client, definitions)` and
startup waits for it to finish. Registration uses individual upserts for the
two application-level commands, preserving unrelated command definitions.
These commands support server installation and server channels only. For the
first live test, install this application only in your private test server.
This registration scope is application-wide: commands also become available in
other servers where you install the app. There is no separate `bot:register`
script in this UML implementation.

Wait for `Discord bot ready; command registration completed.` in the terminal.
In your test server, use `/create`, enter a name, and select a race and class
from the autocomplete suggestions. Then use `/character` to view the save.
For example: name Darwin, race Land Squid, class Battle-Felon.

Try `/create` again to confirm duplicate protection, then have a second account
create a character. Stop the bot with Ctrl+C, restart it, and use `/character` to
check catch-up. Shutdown finishes requests already in progress before closing.
Run one bot process for a given save directory.

### UML alignment in this phase

| File | Implemented functions, in UML order |
| --- | --- |
| `main.ts` | `main`, `installShutdownHooks`, `stopApplication`; existing console helpers follow |
| `config.ts` | `loadConfig`, `requiredString`; scheduler/web helpers deferred |
| `bot/Bot.ts` | `startBot`, `stopBot`, `onReady`, `onInteraction`, `onClientError` |
| `bot/Commands.ts` | `buildCommandDefinitions`, `registerCommands`, `handleCommand`, `handleAutocomplete`, `handleCreate`, `handleCharacter`, `getGuildContext`, `replyFailure` |
| `bot/Views.ts` | `buildCharacterEmbed`, `buildErrorReply`, `formatProgress`, `formatEquipment`, `formatInventory`, `formatSpells`, `formatQuestHistory`, `fitEmbed` |

Guild services, guild commands, the guild embed, and both returned guild-access
methods are deferred. No guild-management permissions or server-setting edits
are implemented. `getGuildContext` temporarily returns `PlayerKey` (server/user
IDs), rather than the future `GuildActor` permission object.

`BotServices` contains only `characters: CharacterServiceApi`. The bootstrap
binds its functions to the configured save directory. `AppConfig` currently
contains `bot` and `savesDirectory`; database/scheduler/web configuration is
future work. `CommandDefinition` and `EmbedPayload` are plain Discord API data
objects; no extra command service interface or builder instance is required.

The tests use simulated interactions and the real local character service.
Lifecycle checks mock the SDK's login, registration, and disconnect operations;
they never connect to Discord or require a token. A live Discord test still
needs your application, token, and installed bot.

Official references:
[application commands](https://docs.discord.com/developers/interactions/application-commands),
[bot setup](https://docs.discord.com/developers/quick-start/getting-started),
[discord.js](https://discord.js.org/docs/packages/discord.js/14).
