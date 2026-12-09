import type { GuildContribution, GuildQuestState, GuildState, GuildProjectState } from "./GuildState";
import type { CharacterState, PrimeStat } from "./CharacterState";
import { getGuildQuestDefinition } from "./GuildQuestData";
import { GameError } from "./Error";
import { advanceProgress } from "./ProgressMath";

const PRIME_STATS: readonly PrimeStat[] = ["STR", "CON", "DEX", "INT", "WIS", "CHA"];
const MS_PER_HOUR = 3_600_000;

// 1. Export: createGuildState
export function createGuildState(
	guildId: string,
	atMs: number,
	serverName: string,
): GuildState {
	if (!Number.isSafeInteger(atMs) || atMs < 0) {
		throw new RangeError("atMs must be a non-negative safe integer.");
	}

	const guild: GuildState = {
		schemaVersion: 1,
		guildId,
		guildName: `Guild of ${serverName}`,
		guildLevel: 1,
		guildMemberCount: 0,
		completedQuestCount: 0,
		activeQuest: null,
		lastSimulatedAtMs: atMs,
		upgrades: [],
		activeProject: null,
	};

	guild.activeQuest = selectNextQuest(guild, atMs);
	return guild;
}

// 2. Export: contributionRate
/** Current contribution points per hour from one character. */
export function contributionRate(character: CharacterState, guild: GuildState): number {
	if (!Number.isSafeInteger(guild.guildLevel) || guild.guildLevel < 1) {
		throw new RangeError("guildLevel must be a positive safe integer.");
	}

	for (const stat of PRIME_STATS) {
		if (!Number.isFinite(character.Stats[stat]) || character.Stats[stat] < 0) {
			throw new RangeError(`${stat} must be non-negative and finite.`);
		}
	}

	const highestStat = Math.max(...PRIME_STATS.map((stat) => character.Stats[stat]));
	const baseRate = 10;
	const statMultiplier = highestStat / 10;
	const guildMultiplier = guild.guildLevel / 5;
	const rate = baseRate * statMultiplier * guildMultiplier;

	if (!Number.isFinite(rate)) {
		throw new RangeError("Contribution rate must be finite.");
	}

	return rate;
}

// 3. Export: guildContributionRate (new)
/** Sum the current hourly rates of this guild's registered character states. */
export function guildContributionRate(
	characters: readonly CharacterState[],
	guild: GuildState,
): number {
	const rate = characters.reduce(
		(total, character) => total + contributionRate(character, guild),
		0,
	);

	if (!Number.isFinite(rate)) {
		throw new RangeError("Total guild contribution rate must be finite.");
	}

	return rate;
}

// 4. Export: calculateContribution
/** Earned work for one fixed-rate interval. Fractional points are retained. */
export function calculateContribution(
	userId: string,
	rate: number,
	elapsedMs: number,
): GuildContribution {
	if (!Number.isFinite(rate) || rate < 0) {
		throw new RangeError("rate must be non-negative and finite.");
	}
	if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
		throw new RangeError("elapsedMs must be a non-negative safe integer.");
	}

	const contributionPoints = rate * (elapsedMs / MS_PER_HOUR);
	if (!Number.isFinite(contributionPoints)) {
		throw new RangeError("Contribution points must be finite.");
	}

	return { userId, elapsedMs, contributionPoints };
}

// 5. Existing placeholder: replaced by start/complete project operations in step 5.
/** @deprecated Upgrade projects are not implemented yet. Never grants a level. */
export function purchaseGuildUpgrade(guild: GuildState, upgradeId: string): never {
	throw new Error(
		`Upgrade project ${upgradeId} for guild ${guild.guildId} is not implemented yet.`,
	);
}

// 6. Private helper: selectNextQuest
function selectNextQuest(guild: GuildState, atMs: number): GuildQuestState | null {
	if (!Number.isSafeInteger(guild.completedQuestCount) || guild.completedQuestCount < 0) {
		throw new RangeError("completedQuestCount must be a non-negative safe integer.");
	}

	const questNumber = guild.completedQuestCount + 1;
	const definition = getGuildQuestDefinition(`guild-quest-${questNumber}`, guild.guildLevel);
	if (!definition) return null; // Post-catalog generation is a later task.

	return {
		instanceId: `${guild.guildId}:quest:${questNumber}`,
		definitionId: definition.id,
		name: definition.name,
		progress: 0,
		target: definition.contribution,
		startedAtMs: atMs,
	};
}

export function startGuildUpgrade(
	guild: GuildState,
	upgradeId: string,
	atMs: number = guild.lastSimulatedAtMs,
): GuildProjectState {
	if (typeof upgradeId !== "string" || upgradeId.length === 0) {
		throw new GameError(
			"INVALID_OPTION",
			`Upgrade ${upgradeId} is not available for guild ${guild.guildId}.`,
		);
	}

	if (!Number.isSafeInteger(atMs) || atMs < 0) {
		throw new GameError(
			"INVALID_OPTION",
			"atMs must be a non-negative safe integer.",
		);
	}

	const existingProject = guild.activeProject;
	if (existingProject?.upgradeId === upgradeId) {
		return existingProject;
	}

	if (!guild.upgrades.some((u) => u.upgradeId === upgradeId)) {
		throw new GameError(
			"UPGRADE_LOCKED",
			`Upgrade ${upgradeId} is not available for guild ${guild.guildId}.`,
		);
	}

	const upgrade = guild.upgrades.find((u) => u.upgradeId === upgradeId);
	if (!upgrade) {
		throw new GameError(
			"UPGRADE_LOCKED",
			`Upgrade ${upgradeId} not found in guild ${guild.guildId}.`,
		);
	}

	if (!Number.isSafeInteger(upgrade.level) || upgrade.level < 0) {
		throw new GameError(
			"INVALID_OPTION",
			`Upgrade ${upgradeId} level must be a non-negative safe integer.`,
		);
	}

	const targetLevel = upgrade.level + 1;
	if (!Number.isSafeInteger(targetLevel) || targetLevel < 1) {
		throw new GameError(
			"INVALID_OPTION",
			`Upgrade ${upgradeId} target level must be a positive safe integer.`,
		);
	}

	const target = 100;
	if (!Number.isSafeInteger(target) || target <= 0) {
		throw new GameError(
			"INVALID_OPTION",
			"Upgrade project target must be a positive safe integer.",
		);
	}
	if (existingProject) {
		throw new GameError(
			"UPGRADE_LOCKED",
			`Guild ${guild.guildId} already has an active upgrade project.`,
		);
	}

	const project: GuildProjectState = {
		upgradeId,
		targetLevel,
		progress: 0,
		target,
		startedAtMs: atMs,
	};

	guild.activeProject = project;
	return project;
}

export function completeGuildUpgrade(guild: GuildState): void {
	const project = guild.activeProject;

	if (!project) {
		throw new GameError(
			"UPGRADE_LOCKED",
			`Guild ${guild.guildId} has no active upgrade project to complete.`,
		);
	}		

	//increase project level of the upgrade by 1.
	if (project.progress >= project.target) {
		guild.upgrades = guild.upgrades.map((u) =>
			u.upgradeId === project.upgradeId ? { ...u, level: project.targetLevel } : u,
		);
		guild.activeProject = null;
	}else{
		throw new GameError(
			"INSUFFICIENT_CONTRIBUTION",
			`Guild ${guild.guildId} has not met the contribution target for upgrade ${project.upgradeId}.`,
		);
	}

}
export function advanceGuild(
	guild: GuildState,
	contributions: readonly GuildContribution[],
	elapsedMs: number,
) {
	if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
		throw new RangeError(
			"elapsedMs must be a non-negative safe integer.",
		);
	}

	const completedAtMs = guild.lastSimulatedAtMs + elapsedMs;

	if (!Number.isSafeInteger(completedAtMs)) {
		throw new RangeError("Resulting simulation time is invalid.");
	}

	// 1. Sum the work earned by the guild's members.
	const points = contributions.reduce((total, contribution) => {
		if (
			contribution.elapsedMs !== elapsedMs
			|| !Number.isFinite(contribution.contributionPoints)
			|| contribution.contributionPoints < 0
		) {
			throw new RangeError(
				"Contributions must contain valid work for this interval.",
			);
		}

		return total + contribution.contributionPoints;
	}, 0);

	if (!Number.isFinite(points)) {
		throw new RangeError("Total contribution must be finite.");
	}

	const quest = guild.activeQuest;
	const project = guild.activeProject;

	// 2. Calculate both results before changing either object.
	const questResult = quest
		? advanceProgress(quest.progress, quest.target, points)
		: null;

	const projectResult = project
		? advanceProgress(project.progress, project.target, points)
		: null;

	// 3. Apply the calculated progress.
	if (quest && questResult) {
		quest.progress = questResult.progress;
	}

	if (project && projectResult) {
		project.progress = projectResult.progress;
	}

	// 4. Handle completed projects using your existing function.
	if (projectResult?.completed) {
		completeGuildUpgrade(guild);
	}

	// 5. Handle completed quests.
	if (questResult?.completed) {
		guild.guildLevel += 1;
		guild.completedQuestCount += 1;
		guild.activeQuest = selectNextQuest(guild, completedAtMs);
	}

	// 6. Return work that still needs to be routed or saved.
	return {
		contributionPoints: points,
		questOverflow: questResult?.overflow ?? points,
		upgradeOverflow: projectResult?.overflow ?? 0,
	};
}