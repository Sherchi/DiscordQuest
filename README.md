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

Use Node.js 24.17 or newer. Run `npm ci` from the repository root to install all workspaces. The API and web app currently provide startup checks. The bot still uses the game package and JSON saves directly.

| Root command | What starts |
| --- | --- |
| `npm run dev` | All three development processes |
| `npm run dev:bot` | Bot watcher with offline command preview by default |
| `npm run dev:api` | NestJS at [GET /api/health](http://127.0.0.1:3000/api/health) |
| `npm run dev:web` | React development page at [localhost:5173](http://localhost:5173) |
| `npm start` | Original two-player console check |
| `npm run bot` | Live Discord bot using `DISCORD_TOKEN` from the root `.env` |

For a connected development bot, set `DEV_DISCORD_TOKEN` in the root `.env.development` using a separate Discord application. Restart the watcher after changing this file. Development saves go to `saves/development`. Without that token the watcher previews the commands without connecting to Discord.

The apps live in `apps/bot`, `apps/api` and `apps/web`. Shared simulation code and the current repository live in `packages/game`. Run `npm run typecheck`, `npm test` and `npm run build -w @discordquest/web` from the root to verify changes.

## Credits

Inspired by **Progress Quest**, created by **Eric Fredricksen**, and its original absurd approach to RPG progression. DiscordQuest brings that spirit to a shared Discord guild experience.

Original Progress Quest source and data retain their copyright and permission notices in the relevant files.
