import {CharacterTraits} from "./CharacterState";

export type GuildState  = {
    schemaVersion: 1,
    guildId: string,
    guildName: string,
    guildLevel: number,
    guildMemberCount: number,
    activeQuest: string,
    lastSimulatedAtMs: number,
}

export type GuildQuestState = {
    instanceId: string,
    definitionId: string,
    progress: number,
    startedAtMs: number,
}

export type GuildUpdateState = {
    upgradeId: string,
    level: number,
}

export type guildMemberSummary = {
    userId: string,
    userName: CharacterTraits["Name"],
    userLevel: CharacterTraits["Level"],
    userRace: CharacterTraits["Race"],
    userClass: CharacterTraits["Class"],
    contribution: number,
}