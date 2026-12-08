import {CharacterTraits} from "./CharacterState";

export type GuildState  = {
    schemaVersion: 1,
    guildId: string,
    guildName: string,
    guildLevel: number,
    guildMemberCount: number,
    activeQuest: GuildQuestState | null;
    lastSimulatedAtMs: number,
}

export type GuildQuestState = {
    instanceId: string,
    definitionId: string,
    progress: number,
    target: number;
    startedAtMs: number,
}

export type GuildUpgradeState = {
    upgradeId: string,
    level: number,
}

export type GuildMemberSummary = {
    userId: string,
    userName: CharacterTraits["Name"],
    userLevel: CharacterTraits["Level"],
    userRace: CharacterTraits["Race"],
    userClass: CharacterTraits["Class"],
    contribution: number,
}

export type GuildContribution = {
    userId: string,
    elapsedMs: number,
    contributionPoints: number,
}