import type { CharacterTraits } from "./CharacterState";

export type GuildState = {
	schemaVersion: 2;
	guildId: string;
	guildName: string;
	guildLevel: number;
	guildMemberCount: number;
	/** Earned guild work, credited once and retained when characters are removed. */
	totalContributionEarned: number;
	/** Completed opening quests; the next quest number is this value + 1. */
	completedQuestCount: number;
	activeQuest: GuildQuestState | null;
	lastSimulatedAtMs: number;
	upgrades: GuildUpgradeState[];
	activeProject: GuildProjectState | null;
	/** Surplus from a completed work bar, retained until an eligible successor. */
	questCarry: number;
	upgradeCarry: number;
};

export type GuildQuestState = {
	instanceId: string;
	definitionId: string;
	/** Snapshot the display name and target when the quest starts. */
	name: string;
	progress: number;
	target: number;
	startedAtMs: number;
};

export type GuildUpgradeState = {
	upgradeId: string;
	level: number;
};

export type GuildMemberSummary = {
	userId: string;
	userName: CharacterTraits["Name"];
	userLevel: CharacterTraits["Level"];
	userRace: CharacterTraits["Race"];
	userClass: CharacterTraits["Class"];
	contribution: number;
};

export interface GuildLeaderboardEntry extends GuildMemberSummary {
	/** Competition ranking: equal contribution receives equal rank (1, 1, 3). */
	rank: number;
}

export interface GuildLeaderboardSnapshot {
	guild: GuildState;
	entries: GuildLeaderboardEntry[];
	contributionPerHour: number;
	serverTimeMs: number;
}

export type GuildContribution = {
	userId: string;
	elapsedMs: number;
	contributionPoints: number;
};

export type GuildProjectState = {
	upgradeId: string;
	targetLevel: number;
	progress: number;
	target: number;
	startedAtMs: number;
};

export interface GuildSnapshot {
	guild: GuildState;
	members: GuildMemberSummary[];
	contributionPerHour: number;
	serverTimeMs: number;
	pending: boolean;
}
