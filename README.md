# DiscordQuest

A local, persistent Progress Quest character simulator. The Discord integration
can use the same creation, progression, and storage functions later.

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
DISCORD_APPLICATION_ID=your_application_id
DISCORD_GUILD_ID=your_test_server_id
DISCORDQUEST_SAVE_DIR=saves/discord
```

Keep the token in that local file; `.env` files are excluded from Git. IDs are
strings. The directory setting is optional; bot saves default to
`saves/discord/<server-id>/<user-id>.json`, separate from the console check.

### 3. Register, then run

```sh
npm ci
npm run typecheck
npm test
npm run bot:register
npm run bot
```

Registration uses individual upserts for `/create` and `/character` in the test
server. It does not delete unrelated command definitions. Run registration again
when command definitions change; ordinary bot restarts do not register commands.
The configured server is only the command-registration target. Character
ownership always comes from the server/user IDs in the received interaction.

Wait for the `Connected as ...` terminal message. In your test server, run:

```text
/create name:Darwin race:Land Squid class:Battle-Felon
/character
```

Try `/create` again to confirm duplicate protection, then have a second account
create a character. Stop the bot with Ctrl+C, restart it, and use `/character` to
check catch-up. Shutdown finishes requests already in progress before closing.
Run one bot process for a given save directory.

### The three bot files

| File | Responsibility |
| --- | --- |
| `bot/Bot.ts` | Configuration, registration mode, Discord connection, events, shutdown |
| `bot/Commands.ts` | Command definitions, autocomplete, ownership from Discord, service calls |
| `bot/Views.ts` | Format a character snapshot as an embed; no game calculations |

The added tests use simulated interactions and the real local character service;
they do not connect to Discord or need a token. A live Discord test still needs
your application, token, and test server.

Official references:
[application commands](https://docs.discord.com/developers/interactions/application-commands),
[bot setup](https://docs.discord.com/developers/quick-start/getting-started),
[discord.js](https://discord.js.org/docs/packages/discord.js/14).
