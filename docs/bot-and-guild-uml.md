# Bot and guild UML — implemented build

This replaces the affected contracts in the earlier blueprint. The implementation preserves existing personal game rules while wiring the guild into Discord. A module box is a file, not a required class. Service factories return interfaces; private helpers stay in their owning file. Existing standalone character exports remain console-prototype operations; the bot uses the bound shared factory.

## Dependencies

```mermaid
flowchart TD
    Main["main.ts"] --> Bot["bot/Bot.ts"]
    Main --> Services["CharacterService and GuildService"]
    Bot --> Commands["bot/Commands.ts"]
    Commands --> Pages["bot/Pagination.ts"]
    Commands --> Views["bot/Views.ts"]
    Pages --> Views
    Commands --> Services
    Services --> Coordinator["game/ProgressionService.ts"]
    Coordinator --> Personal["game/Progression.ts"]
    Coordinator --> Shared["game/GuildProgression.ts"]
    Coordinator --> Repository["storage/GameRepository.ts"]
    Shared --> Content["GuildQuestData and GuildUpgradeData"]
    Repository --> Validation["game/SaveLoad.ts validation"]
```

Pagination stores transient display sessions, never game progress. Arrow requests do not reach application services; Refresh does. Snapshots and button messages are bound to the requesting user, server, and message. Sessions expire, are bounded, serialize their own updates, and are cleared on shutdown.

## Runtime operations and ordering

| File | Exported functions / returned API, in source order | Private helpers / ownership |
| --- | --- | --- |
| `main.ts` | `main` | `installShutdownHooks`, `stopApplication`, existing console verification helpers. Constructs repository → coordinator → character/guild services → bot. |
| `bot/Bot.ts` | `startBot(config, services)`, `stopBot(handle)` | `onReady(client, handle)`, `onGuildCreate(guild, handle)`, `onInteraction(interaction, handle)`, `onClientError`, `track`. Client lifecycle; all interaction/join promises are drained. |
| `bot/Commands.ts` | `buildCommandDefinitions`, `registerCommands`, `handleCommand`, `handleAutocomplete`, new `handleButton` | `handleCreate`, `handleCharacter`, `handleGuild`, `handleUpgrade`, `getGuildContext`, `replyFailure`, `ensureGuild`. `/goal` remains deferred. |
| `bot/Views.ts` | `buildCharacterEmbed`, `buildCharacterPages`, `buildGuildEmbed`, `buildGuildPages`, `buildErrorReply` | `formatProgress`, `formatWork`, `progressMeter`, `points`, `rowPages`, `fitEmbed`. Plain SDK payloads; all rows are paginated rather than silently capped. |
| `bot/Pagination.ts` | `createPagination(options): PaginationApi` → `open(interaction, pages, refresh)`, `handleButton(interaction)`, `clear()` | Factory-local expiry pruning; private `payload` builds Previous/counter/Next/Refresh. Button acknowledgements precede queued/backend work. |
| `game/CharacterService.ts` | `createCharacterService(progression): CharacterServiceApi` → existing create/get operation names; existing standalone create/get exports remain | Shared factory uses guild-wide catch-up and normalizes creation time. Existing per-file path/queue helpers belong to the console implementation. |
| `game/GuildService.ts` | `createGuildService(progression): GuildServiceApi` → `ensureGuild(guildId, serverName)`, `getGuild(guildId)`, `startUpgrade(player, upgradeId)` | `makeGuildSnapshot`; member identity comes from the Discord interaction and is checked against registered records. |
| `game/ProgressionService.ts` | `createProgressionService(deps): ProgressionServiceApi` → `ensureGuild`, `withCurrentGuild`, `catchUpGuild`, `newSeed` | Factory-local `run`, then `advanceSnapshot`, `time`. Owns clocks, common cursors, bounded updates, and synchronous snapshot actions. |
| `storage/GameRepository.ts` | `createGameRepository(directory): GameRepository` → `withGuildTransaction(guildId, action)`; `assertId` | `loadSnapshot`, `loadCharacterFiles`, `writeSnapshot`, `assertGuildRecords`. Stages snapshots and replaces one combined file only after successful operations. |
| `game/GuildProgression.ts` | `createGuildState`, `contributionRate`, `guildContributionRate`, `calculateContribution`, `getNextGuildBoundaryMs`, `advanceGuild`, `startGuildUpgrade`, `completeGuildUpgrade`, deprecated `purchaseGuildUpgrade` | `completeGuildQuest`, `selectNextQuest`. Work/overflow and deterministic transitions; no timers, file operations, or Discord calls. |
| `game/GuildQuestData.ts` | `getGuildQuestDefinition(id, guildLevel)`, `generateGuildQuestName(random)`, `getQuestCost(guildLevel)` | Existing names/templates/fragments remain unchanged. Price is resolved when an instance starts. |
| `game/GuildUpgradeData.ts` | `getGuildUpgradeDefinition(id)` | `GUILD_UPGRADES`: Workshop and Tavern, provisional 100-point targets; no gameplay bonuses are claimed yet. |
| `game/Progression.ts` | Existing `levelUpTime`, `advanceCharacter`; new `getNextCharacterBoundaryMs`, `settleCharacterBoundary` | Existing internal `ProgressionEngine` gains immediate-transition settlement. `advanceCharacter(state, 0)` remains a no-op. |
| `game/ProgressMath.ts` | Existing `getProgressSummary`, `advanceProgress` | Shared positive-target work-bar math; no game ownership or completion rewards. |

## State ownership

```mermaid
classDiagram
    direction TB
    class GuildState {
        guildId: string
        guildLevel: number
        completedQuestCount: number
        lastSimulatedAtMs: number
        questCarry: number
        upgradeCarry: number
    }
    class GuildQuestState {
        instanceId: string
        definitionId: string
        name: string
        progress: number
        target: number
        startedAtMs: number
    }
    class GuildProjectState {
        upgradeId: string
        targetLevel: number
        progress: number
        target: number
        startedAtMs: number
    }
    class CharacterRecord {
        guildId: string
        userId: string
        lastSimulatedAtMs: number
        guildContributionTotal: number
        character: CharacterState
    }
    GuildState "1" *-- "0..1" GuildQuestState : activeQuest
    GuildState "1" *-- "0..1" GuildProjectState : activeProject
    GuildState "1" -- "0..*" CharacterRecord : registered characters
```

`GuildState.ts` owns guild types and `GuildSnapshot`; `CharacterState.ts` owns `CharacterRecord`. `GuildSnapshot` includes detached state, member summaries, contribution/hour, and server time. Repository-owned `GuildRecords` is the combined save envelope with a dictionary of characters. Coordinator-owned contexts/actions/update results are transient. `Pagination.ts` owns transient `PageSession` display state; the browser/Discord components never receive RNG or saved game authority.

## Shared update contract

1. Initialize once under the same guild transaction lock. Existing personal JSONs are imported once; personal progress is preserved up to a shared cutover. Guild contribution starts at that cutover. Original files stay unchanged.
2. Capture a fixed request time. Load the combined snapshot and clamp backwards clock movement without rewinding state.
3. Settle zero-time personal transitions. Calculate each character's points/hour from interval-start stats and guild level.
4. Step to the next personal activity, guild quest, upgrade completion, or requested-time boundary. Use integer milliseconds and retain surplus work.
5. Advance personal states; apply the interval's contribution to both eligible guild tracks. Settle project effects before starting successor quests; freeze each new quest's price/name at its start. Credit each player's lifetime guild contribution once.
6. Persist all character/guild states, RNG, totals, and cursors together. Return detached results only after commit. Failed operations do not replace the snapshot.
7. Large catch-up commits bounded chunks and returns retryable UPDATING before running a stale creation/project action. A later request continues from the committed cursor.

The store uses one combined JSON file per guild and a shared in-process queue. Multiple processes writing the same directory require a datastore with cross-process transactions/locking; a generic Database or StateCodec abstraction is not required for this single-process prototype.

## Current versus future

Implemented: `/create`, `/character`, `/guild`, `/upgrade`; automatic guild creation/backfill; shared persistence/catch-up; unviewed-member credit; separate work projects; retained surplus; 100 fixed quests plus deterministic generated names; arrow pagination/Refresh/expiry and orderly shutdown.

Future: final project economics/effects, management-role policy, optional preferred goals, member departure/return policy, proactive scheduling/notifications, optional authenticated dashboard, and a cross-process database if deployment needs it. Guild save names do not automatically rename with the Discord server. The current project-start policy permits registered character owners and does not require Discord Manage Server permission.

## SDK references

- [discord.js buttons](https://discordjs.guide/legacy/interactive-components/buttons)
- [Component interaction acknowledgement and updates](https://discordjs.guide/legacy/interactive-components/interactions)
- [Discord interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding)

The bot uses embeds with supported action-row buttons. It does not set the Components V2 flag, which would replace embeds/content with a different layout model.
