import {GuildState,
     GuildQuestState, 
     GuildUpgradeState, 
     GuildContribution, 
    } from "./GuildState";
import {CharacterState} from "./CharacterState";
import {PrimeStat} from "./CharacterState";


export function createGuildState(guildId: string, atMs: number, seed: number, serverName: string): GuildState {
    return {
        schemaVersion: 1,
        guildId,
        guildName: `Guild of ${serverName}`,
        guildLevel: 1,
        guildMemberCount: 0,
        activeQuest: null,
        lastSimulatedAtMs: atMs,
    };
}


export function contributionRate(character: CharacterState, guild: GuildState): number {

    const statNames: PrimeStat[] = ["STR", "CON", "DEX", "INT", "WIS", "CHA"];
    const highestValue = statNames.reduce((highest, stat) =>
        character.Stats[stat] > character.Stats[highest] ? stat : highest
    );
    const highestStat = character.Stats[highestValue];

    // Contribution rate is based on character level and guild level.
    // This is a placeholder formula; adjust as needed for game balance.
    const baseRate = 10; // Base contribution points per hour
    const statMultiplier = highestStat / 10; // Higher stated characters contribute more
    const guildMultiplier = guild.guildLevel / 5; // Higher level guilds have better contribution rates
    return baseRate * statMultiplier * guildMultiplier;
}


//FINISH THIS AFTER IMPLMENTING GUILD QUESTS
export function calculateContribution(userId: string, rate: number, elapsedMs: number): GuildContribution {
    const elapsedHours = elapsedMs / (1000 * 60 * 60);
    const contributionPoints = rate * elapsedHours;

    return {
        userId,
        elapsedMs,
        contributionPoints,
    };
}



export function purchaseGuildUpgrade(guild: GuildState, upgradeId: string): void {
    // Placeholder logic for purchasing a guild upgrade.
    // In a real implementation, you would check if the guild has enough resources,
    // apply the upgrade effects, and return the new guild level or status.
    guild.guildLevel += 1; // Example: increment guild level
    throw new Error("Guild upgrades are not implemented yet.");
}

export function getUpgradeCost(guild: GuildState, upgradeId: string): number {
    // Placeholder logic for calculating the cost of a guild upgrade.
    // In a real implementation, you would look up the upgrade cost based on the upgradeId and currentLevel.
    return 100 * (guild.guildLevel + 1); // Example: cost increases with level
}


function selectNextQuest(guild: GuildState): GuildQuestState | null {
    // Placeholder logic for selecting the next guild quest.
    // In a real implementation, you would select a quest based on guild level, member count, etc.
    return {
        instanceId: "quest123",
        definitionId: "def456",
        progress: 0,
        target: 100,
        startedAtMs: Date.now(),
    };
}


