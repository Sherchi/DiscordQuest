import type { GuildContribution, GuildQuestState, GuildState, GuildProjectState } from "./GuildState";
import type { CharacterState, PrimeStat } from "./CharacterState";
import { generateGuildQuestName, getGuildQuestDefinition, getQuestCost } from "./GuildQuestData";
import { GameError } from "./Error";
import { advanceProgress } from "./ProgressMath";
import { getGuildUpgradeDefinition } from "./GuildUpgradeData";
import { createRandom } from "./Random";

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
		schemaVersion: 2,
		guildId,
		guildName: `Guild of ${serverName}`,
		guildLevel: 1,
		guildMemberCount: 0,
		totalContributionEarned: 0,
		completedQuestCount: 0,
		activeQuest: null,
		lastSimulatedAtMs: atMs,
		upgrades: [],
		activeProject: null,
		questCarry: 0,
		upgradeCarry: 0,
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

/** Integer-millisecond simulation; rate changes apply at the next interval. */
export function getNextGuildBoundaryMs(guild: GuildState, totalRate: number): number {
	if (!Number.isFinite(totalRate) || totalRate < 0) throw new RangeError("Invalid total rate.");
	const time = (bar: { progress: number; target: number } | null, carry: number) => {
		if (!bar) return Infinity;
		const remaining = bar.target - bar.progress - carry;
		if (remaining <= 0) return 0;
		return totalRate === 0 ? Infinity : Math.max(1, Math.ceil(remaining / totalRate * MS_PER_HOUR));
	};
	return Math.min(time(guild.activeQuest, guild.questCarry), time(guild.activeProject, guild.upgradeCarry));
}

export function advanceGuild(guild: GuildState, contributions: readonly GuildContribution[], elapsedMs: number) {
	if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) throw new RangeError("Invalid elapsed time.");
	const atMs = guild.lastSimulatedAtMs + elapsedMs;
	if (!Number.isSafeInteger(atMs)) throw new RangeError("Invalid simulation time.");
	const ids = new Set<string>();
	const points = contributions.reduce((sum, entry) => {
		if (ids.has(entry.userId) || entry.elapsedMs !== elapsedMs || !Number.isFinite(entry.contributionPoints) || entry.contributionPoints < 0) {
			throw new RangeError("Invalid or duplicate guild contribution.");
		}
		ids.add(entry.userId);
		return sum + entry.contributionPoints;
	}, 0);
	if (!Number.isFinite(points)) throw new RangeError("Total work must be finite.");
	const totalContributionEarned = guild.totalContributionEarned + points;
	if (!Number.isFinite(guild.totalContributionEarned) || guild.totalContributionEarned < 0
		|| !Number.isFinite(totalContributionEarned)) throw new RangeError("Invalid lifetime guild contribution.");
	const quest = guild.activeQuest;
	const project = guild.activeProject;
	const q = quest ? advanceProgress(quest.progress, quest.target, points + guild.questCarry) : null;
	const u = project ? advanceProgress(project.progress, project.target, points + guild.upgradeCarry) : null;
	// Count newly earned work once, regardless of how many progress bars it advances.
	// Applying already-earned carry with zero new work leaves this total unchanged.
	guild.totalContributionEarned = totalContributionEarned;
	if (quest && q) quest.progress = q.progress;
	if (project && u) project.progress = u.progress;
	if (q) guild.questCarry = q.overflow;
	else guild.questCarry += points;
	if (u) guild.upgradeCarry = u.overflow;
	let completedQuestCount = 0;
	const completedUpgradeCount = u?.completed ? 1 : 0;
	if (u?.completed) completeGuildUpgrade(guild);
	while (guild.activeQuest?.progress === guild.activeQuest?.target && guild.activeQuest) {
		if (++completedQuestCount > 1000) throw new RangeError("Too many immediate quest completions.");
		completeGuildQuest(guild, atMs);
		const next = guild.activeQuest;
		if (!next || guild.questCarry === 0) break;
		const carried = advanceProgress(next.progress, next.target, guild.questCarry);
		next.progress = carried.progress;
		guild.questCarry = carried.overflow;
	}
	return { contributionPoints: points, completedQuestCount, completedUpgradeCount,
		questOverflow: guild.questCarry, upgradeOverflow: guild.upgradeCarry };
}

export function startGuildUpgrade(guild: GuildState, upgradeId: string, atMs = guild.lastSimulatedAtMs): GuildProjectState {
	const definition = getGuildUpgradeDefinition(upgradeId);
	if (!definition) throw new GameError("UPGRADE_LOCKED", `Upgrade ${upgradeId} is not available.`);
	if (!Number.isSafeInteger(atMs) || atMs < 0) throw new GameError("INVALID_OPTION", "Invalid atMs.");
	if (guild.activeProject?.upgradeId === upgradeId) return guild.activeProject;
	if (guild.activeProject) throw new GameError("UPGRADE_LOCKED", "This guild already has an active upgrade project.");
	const level = guild.upgrades.find((upgrade) => upgrade.upgradeId === upgradeId)?.level ?? 0;
	if (!Number.isSafeInteger(level) || level < 0 || !Number.isSafeInteger(level + 1)) {
		throw new GameError("INVALID_OPTION", "Invalid upgrade level.");
	}
	guild.activeProject = { upgradeId, targetLevel: level + 1, progress: 0, target: definition.target, startedAtMs: atMs };
	return guild.activeProject;
}

export function completeGuildUpgrade(guild: GuildState): void {
	const project = guild.activeProject;
	if (!project) throw new GameError("UPGRADE_LOCKED", "There is no active upgrade project.");
	if (project.progress < project.target) throw new GameError("INSUFFICIENT_CONTRIBUTION", "This upgrade is still in progress.");
	const upgrade = guild.upgrades.find((entry) => entry.upgradeId === project.upgradeId);
	if (upgrade) upgrade.level = project.targetLevel;
	else guild.upgrades.push({ upgradeId: project.upgradeId, level: project.targetLevel });
	guild.activeProject = null;
}

/** @deprecated Use startGuildUpgrade; projects complete from earned work. */
export function purchaseGuildUpgrade(guild: GuildState, upgradeId: string): never {
	throw new Error(`Upgrade ${upgradeId} for ${guild.guildId} is not implemented as a purchase.`);
}

function completeGuildQuest(guild: GuildState, atMs: number): void {
	if (!Number.isSafeInteger(guild.guildLevel + 1) || !Number.isSafeInteger(guild.completedQuestCount + 1)) throw new RangeError("Guild level limit reached.");
	guild.guildLevel += 1;
	guild.completedQuestCount += 1;
	guild.activeQuest = selectNextQuest(guild, atMs);
}

function selectNextQuest(guild: GuildState, atMs: number): GuildQuestState {
	const number = guild.completedQuestCount + 1;
	const definition = getGuildQuestDefinition(`guild-quest-${number}`, guild.guildLevel);
	return {
		instanceId: `${guild.guildId}:quest:${number}`,
		definitionId: definition?.id ?? `generated-${number}`,
		name: definition?.name ?? generateGuildQuestName(createRandom(`${guild.guildId}:quest:${number}`)),
		progress: 0, target: definition?.contribution ?? getQuestCost(guild.guildLevel), startedAtMs: atMs,
	};
}
