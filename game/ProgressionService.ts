import { randomUUID } from "node:crypto";
import { setImmediate as yieldTurn } from "node:timers/promises";
import type { GameRepository, GuildRecords } from "../storage/GameRepository";
import { advanceCharacter, getNextCharacterBoundaryMs, settleCharacterBoundary } from "./Progression";
import { advanceGuild, calculateContribution, contributionRate, createGuildState, getNextGuildBoundaryMs } from "./GuildProgression";
import { GameError } from "./Error";

export type CurrentGuildContext = GuildRecords & { nowMs: number };
export type GuildAction<T> = (context: CurrentGuildContext) => T;
export interface GuildUpdateResult {
	requestedThroughMs: number;
	simulatedThroughMs: number;
	pending: boolean;
	updatedCharacters: number;
}
export interface ProgressionServiceApi {
	ensureGuild(guildId: string, serverName: string): Promise<GuildRecords["guild"]>;
	withCurrentGuild<T>(guildId: string, action: GuildAction<T>): Promise<T>;
	catchUpGuild(guildId: string, throughMs: number): Promise<GuildUpdateResult>;
	newSeed(): string;
}

export function createProgressionService(deps: {
	repository: GameRepository;
	now?: () => number;
	newSeed?: () => string;
	maxSteps?: number;
	budgetMs?: number;
	requestBudgetMs?: number;
}): ProgressionServiceApi {
	const now = deps.now ?? Date.now;
	const maxSteps = deps.maxSteps ?? 10_000;
	const budgetMs = deps.budgetMs ?? 150;
	const requestBudgetMs = deps.requestBudgetMs ?? 5_000;
	if (!Number.isSafeInteger(maxSteps) || maxSteps < 1 || !Number.isFinite(budgetMs) || budgetMs <= 0
		|| !Number.isFinite(requestBudgetMs) || requestBudgetMs < 0) throw new RangeError("Invalid catch-up budget.");
	return {
		async ensureGuild(guildId, serverName) {
			const requested = time(now());
			return deps.repository.withGuildTransaction(guildId, async (tx) => {
				const existing = await tx.loadSnapshot();
				if (existing) return structuredClone(existing.guild);
				const characters = await tx.loadCharacterFiles();
				const cutover = Math.max(requested, ...Object.values(characters).map((record) => record.lastSimulatedAtMs));
				for (const member of Object.values(characters)) {
					// One-time import: personal progress is preserved, guild credit begins now.
					while (member.lastSimulatedAtMs < cutover) {
						const step = Math.min(3_600_000, cutover - member.lastSimulatedAtMs);
						advanceCharacter(member.character, step, { maxEvents: 0 });
						member.lastSimulatedAtMs += step;
						await yieldTurn();
					}
					member.character.stamp = cutover;
					member.character.date = new Date(cutover).toString();
				}
				const guild = createGuildState(guildId, cutover, serverName);
				guild.guildMemberCount = Object.keys(characters).length;
				await tx.saveSnapshot({ schemaVersion: 1, guild, characters });
				return structuredClone(guild);
			});
		},
		async withCurrentGuild(guildId, action) {
			const target = time(now());
			const deadline = performance.now() + requestBudgetMs;
			while (true) {
				const attempt = await run(guildId, target, action);
				if (!attempt.update.pending) return attempt.value!;
				if (performance.now() >= deadline) {
					throw new GameError("UPDATING", "The guild is catching up. Use the command or Refresh again shortly.");
				}
				// Every chunk commits progress. Yield before continuing toward the same target.
				await yieldTurn();
			}
		},
		async catchUpGuild(guildId, throughMs) {
			return (await run(guildId, time(throughMs))).update;
		},
		newSeed: deps.newSeed ?? randomUUID,
	};

	async function run<T>(guildId: string, target: number, action?: GuildAction<T>) {
		return deps.repository.withGuildTransaction(guildId, async (tx) => {
			const records = await tx.loadSnapshot();
			if (!records) throw new GameError("INVALID_OPTION", "This server's game guild has not been initialized.");
			const context: CurrentGuildContext = { ...records, nowMs: Math.max(target, records.guild.lastSimulatedAtMs) };
			const update = advanceSnapshot(context, context.nowMs, maxSteps, budgetMs);
			const value = !update.pending && action ? action(context) : undefined;
			if (value instanceof Promise) throw new TypeError("Guild snapshot actions must be synchronous.");
			context.guild.guildMemberCount = Object.keys(context.characters).length;
			await tx.saveSnapshot({ schemaVersion: 1, guild: context.guild, characters: context.characters });
			return { update, value: value === undefined ? undefined : structuredClone(value) };
		});
	}
}

function advanceSnapshot(context: CurrentGuildContext, throughMs: number, maxSteps: number, budgetMs: number): GuildUpdateResult {
	const started = performance.now();
	let steps = 0;
	while (context.guild.lastSimulatedAtMs < throughMs) {
		if (steps >= maxSteps || (steps > 0 && performance.now() - started >= budgetMs)) break;
		steps++;
		const members = Object.values(context.characters);
		for (const record of members) settleCharacterBoundary(record.character);
		const rates = members.map((record) => contributionRate(record.character, context.guild));
		const totalRate = rates.reduce((a, b) => a + b, 0);
		const step = Math.min(
			throughMs - context.guild.lastSimulatedAtMs,
			getNextGuildBoundaryMs(context.guild, totalRate),
			...members.map((record) => getNextCharacterBoundaryMs(record.character)),
		);
		const contributions = members.map((record, index) => calculateContribution(record.userId, rates[index]!, step));
		for (const record of members) advanceCharacter(record.character, step, { maxEvents: 0 });
		advanceGuild(context.guild, contributions, step);
		const processed = context.guild.lastSimulatedAtMs + step;
		context.guild.lastSimulatedAtMs = processed;
		for (const [index, record] of members.entries()) {
			record.guildContributionTotal += contributions[index]!.contributionPoints;
			record.lastSimulatedAtMs = processed;
			record.character.stamp = processed;
			record.character.date = new Date(processed).toString();
		}
	}
	return {
		requestedThroughMs: throughMs, simulatedThroughMs: context.guild.lastSimulatedAtMs,
		pending: context.guild.lastSimulatedAtMs < throughMs,
		updatedCharacters: Object.keys(context.characters).length,
	};
}

function time(value: number): number {
	if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("Invalid clock timestamp.");
	return value;
}
