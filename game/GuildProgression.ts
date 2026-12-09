import type { GuildContribution, GuildQuestState, GuildState } from "./GuildState";
import type { CharacterState, PrimeStat } from "./CharacterState";
import { getGuildQuestDefinition } from "./GuildQuestData";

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
