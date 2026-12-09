# DiscordQuest

A Progress Quest-inspired idle Discord bot. Each Discord server owns one guild, and each registered player owns one character in that server. One Node process serves all guilds.

## Commands and pages

| Command | Behavior |
| --- | --- |
| `/create name race class` | Create a character and show its paginated sheet. |
| `/character` | Catch up the server guild and show your character. |
| `/guild` | Show guild level, shared quest, contribution/hour, projects, and members. |
| `/upgrade name` | Start the Workshop or Tavern project; requires a character in this server. |

Sheets contain one embed at a time. **◀️ Previous**, a page counter, **▶️ Next**, and **🔄 Refresh** appear below it. Character sections are overview, equipment, spells, inventory, and story; guild sections are overview, projects, and members. Long lists continue onto additional pages.

Arrows browse the cached snapshot without awarding time. Refresh asks the same backend for a current snapshot. Only the person who opened a message can use its controls. Controls expire after ten minutes of inactivity or a bot restart; run the command again to reopen them. Rapid clicks are serialized per message.

## Run

Use the Node version declared in package.json, then install dependencies:

```sh
npm ci
```

Create a local `.env` containing your bot token:

```dotenv
DISCORD_TOKEN=your_bot_token
DISCORDQUEST_SAVE_DIR=saves/discord
```

Install the application in your server with the bot and application-command scopes. The bot uses the Guilds intent and does not edit server settings. Its login uses the bot token; the client secret is not used by this bot runtime. No privileged member/message-content intent is needed for these commands or buttons.

```sh
npm run bot
```

Startup registers commands and initializes game guilds for known servers. Joining another server initializes its guild too. Initialization is idempotent, and commands have an initialization fallback. The default name is `Guild of <server name>`; restarting never resets saved progress.

The first projects preserve the existing provisional target of 100 contribution points per rank. They currently award ranks; gameplay bonuses and final balancing remain future work. Any registered character owner may start a project, and a different active project cannot be replaced. Quest and project progress are parallel tracks; surplus from a completed project is retained for its next eligible project.

## Persistence and idle progression

The active bot save is a **single combined JSON snapshot per guild** at:

```text
<save directory>/.guilds/<guildId>.json
```

Guild state, every character, personal RNG state, contribution totals, and cursors are committed together through a temporary-file replacement. Use one running bot process per save directory; the queue serializes this process, not competing processes on different machines.

On first initialization, existing `<save directory>/<guildId>/<userId>.json` files are imported without changing the source files. Personal offline progress is processed up to a common cutover. Guild contribution begins at that cutover, not before the game guild existed. After the combined snapshot exists, it is authoritative; the old character files remain as import sources/backups and are not continuously synchronized.

Character and guild reads advance all registered characters, including people who never request a sheet. The coordinator splits time at character, quest, and project boundaries, using the rate at each interval's start. A new character or project starts earning from its insertion time. Quest cost is resolved from guild level at quest creation, and the active target remains fixed. The first 100 quest names remain unchanged; later names are deterministically generated from the guild ID and quest number without consuming character RNG.

Long catch-up is bounded. An UPDATING reply means processed chunks were saved; use the command or Refresh again. No action is performed against a snapshot that is still behind its requested time.

The standalone console verification remains available and defaults to its separate `saves/two-player-check` directory:

```sh
npm start
```

It retains the original per-character JSON prototype APIs. The live bot uses the shared service factories. Keep console experiments in their separate default directory rather than editing the imported source files as if they were the active bot save.

## Architecture and checks

The updated [bot and guild UML](docs/bot-and-guild-uml.md) documents dependencies, method ordering, the new pagination module, and the shared update contract. Discord adapters handle messages; game rules stay in game modules, and the repository owns saving.

```sh
npm run typecheck
npm test
```

The test script discovers every `tests/*.test.ts` suite. Tests cover mocked Discord commands/events/buttons, complete paginated lists, access/expiry, first-guild import, unviewed-member credit, concurrent requests, frozen quest prices, overflow, chronological rate changes, restart recovery, partial catch-up, and corrupt-file preservation. No Discord connection or token is required by tests.

## Attribution

Upstream Progress Quest source and data retain their copyright and permission
notices in the relevant files.

Official references:
[application commands](https://docs.discord.com/developers/interactions/application-commands),
[bot setup](https://docs.discord.com/developers/quick-start/getting-started),
[discord.js](https://discord.js.org/docs/packages/discord.js/14).
