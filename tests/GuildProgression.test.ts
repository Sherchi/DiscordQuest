import assert from "node:assert/strict";
import test from "node:test";
import type { PrimeStat } from "@discordquest/game/CharacterState";
import {
	createGuildState, contributionRate, guildContributionRate,
	calculateContribution, purchaseGuildUpgrade, startGuildUpgrade, advanceGuild,
} from "@discordquest/game/GuildProgression";
import { getQuestCost } from "@discordquest/game/GuildQuestData";
import { GameError } from "@discordquest/game/Error";
import { makeSave } from "./helpers";

function characterWithHighestStat(highest: number) {
	const character = makeSave().character;
	const stats: readonly PrimeStat[] = ["STR", "CON", "DEX", "INT", "WIS", "CHA"];
	for (const stat of stats) character.Stats[stat] = 10;
	character.Stats.STR = highest;
	return character;
}

test("guild creation starts the first quest at the supplied simulation time", () => {
	const guild = createGuildState("server", 1234, "Test Server");
	assert.equal(guild.guildName, "Guild of Test Server");
	assert.equal(guild.totalContributionEarned, 0);
	assert.equal(guild.completedQuestCount, 0);
	assert.equal(guild.lastSimulatedAtMs, 1234);
	assert.ok(guild.activeQuest);
	assert.equal(guild.activeQuest.instanceId, "server:quest:1");
	assert.equal(guild.activeQuest.definitionId, "guild-quest-1");
	assert.equal(guild.activeQuest.progress, 0);
	assert.equal(guild.activeQuest.target, getQuestCost(1));
	assert.equal(guild.activeQuest.startedAtMs, 1234);
	assert.equal(guild.activeQuest.name, "Find Somewhere to Put the Notice Board");
});

test("existing quest targets do not change when the guild level changes", () => {
	const guild = createGuildState("server", 0, "Test");
	assert.ok(guild.activeQuest);
	const quest = structuredClone(guild.activeQuest);
	guild.guildLevel = 20;
	assert.equal(getQuestCost(guild.guildLevel), 1572);
	assert.equal(guild.activeQuest.target, 1272);
	assert.deepEqual(guild.activeQuest, quest);
});

test("total guild rate sums actual character stats without mutation", () => {
	const guild = createGuildState("server", 0, "Test");
	const characters = [characterWithHighestStat(18), characterWithHighestStat(15)];
	const before = structuredClone({ guild, characters });
	assert.ok(Math.abs(contributionRate(characters[0]!, guild) - 3.6) < 1e-12);
	assert.ok(Math.abs(guildContributionRate(characters, guild) - 6.6) < 1e-12);
	assert.equal(guildContributionRate([], guild), 0);
	assert.deepEqual({ guild, characters }, before);
	guild.guildLevel = 20;
	assert.equal(guildContributionRate(characters, guild), 132);
});

test("elapsed contribution retains fractions and agrees across time partitions", () => {
	const halfHour = calculateContribution("user", 6.6, 1_800_000);
	assert.deepEqual(halfHour, { userId: "user", elapsedMs: 1_800_000, contributionPoints: 3.3 });
	assert.equal(calculateContribution("user", 10, 0).contributionPoints, 0);
	assert.equal(calculateContribution("user", 0, 3_600_000).contributionPoints, 0);
	const whole = calculateContribution("user", 10, 3_600_000).contributionPoints;
	const split = Array.from({ length: 60 }, () => calculateContribution("user", 10, 60_000).contributionPoints).reduce((a, b) => a + b, 0);
	assert.ok(Math.abs(whole - split) < 1e-12);
});

test("invalid rates, times, levels, and character stats are rejected", () => {
	for (const rate of [-1, NaN, Infinity]) {
		assert.throws(() => calculateContribution("user", rate, 1000), RangeError);
	}
	for (const time of [-1, 0.5, NaN, Infinity]) {
		assert.throws(() => calculateContribution("user", 10, time), RangeError);
		assert.throws(() => createGuildState("server", time, "Test"), RangeError);
	}
	const guild = createGuildState("server", 0, "Test");
	const character = characterWithHighestStat(18);
	character.Stats.DEX = NaN;
	assert.throws(() => contributionRate(character, guild), RangeError);
	character.Stats.DEX = 10;
	guild.guildLevel = 0;
	assert.throws(() => contributionRate(character, guild), RangeError);
	assert.throws(() => calculateContribution("user", Number.MAX_VALUE, 7_200_000), RangeError);
});

test("the unfinished upgrade placeholder fails without awarding a guild level", () => {
	const guild = createGuildState("server", 0, "Test");
	const before = structuredClone(guild);
	assert.throws(() => purchaseGuildUpgrade(guild, "workshop"), /not implemented/);
	assert.deepEqual(guild, before);
});

test("starting an upgrade creates a project without changing completed ranks or guild level", () => {
	const guild = createGuildState("server", 1234, "Test");
	guild.upgrades = [{ upgradeId: "workshop", level: 2 }];
	const beforeLevel = guild.guildLevel;
	const beforeUpgrade = structuredClone(guild.upgrades);

	const project = startGuildUpgrade(guild, "workshop", 5678);

	assert.deepEqual(project, {
		upgradeId: "workshop",
		targetLevel: 3,
		progress: 0,
		target: 100,
		startedAtMs: 5678,
	});
	assert.equal(guild.activeProject, project);
	assert.equal(guild.guildLevel, beforeLevel);
	assert.deepEqual(guild.upgrades, beforeUpgrade);
});

test("upgrade starts reject invalid IDs, levels, times, and competing projects", () => {
	const guild = createGuildState("server", 1234, "Test");
	guild.upgrades = [{ upgradeId: "workshop", level: 2 }];

	assert.throws(
		() => startGuildUpgrade(guild, "missing", 1234),
		(error: unknown) => error instanceof GameError
			&& error.code === "UPGRADE_LOCKED"
			&& /not available/.test(error.message),
	);
	for (const invalidTime of [-1, 0.5]) {
		assert.throws(
			() => startGuildUpgrade(guild, "workshop", invalidTime),
			(error: unknown) => error instanceof GameError
				&& error.code === "INVALID_OPTION"
				&& /atMs/.test(error.message),
		);
	}

	guild.upgrades = [{ upgradeId: "workshop", level: -1 }];
	assert.throws(
		() => startGuildUpgrade(guild, "workshop", 1234),
		(error: unknown) => error instanceof GameError
			&& error.code === "INVALID_OPTION"
			&& /level/.test(error.message),
	);
	assert.equal(guild.activeProject, null);

	guild.upgrades = [{ upgradeId: "workshop", level: 2 }, { upgradeId: "tavern", level: 1 }];
	startGuildUpgrade(guild, "workshop", 1234);
	const before = structuredClone(guild);
	assert.throws(
		() => startGuildUpgrade(guild, "tavern", 5678),
		(error: unknown) => error instanceof GameError
			&& error.code === "UPGRADE_LOCKED"
			&& /already has an active/.test(error.message),
	);
	assert.deepEqual(guild, before);
});

test("starting the duplicate active upgrade preserves its existing state", () => {
	const guild = createGuildState("server", 1234, "Test");
	guild.upgrades = [{ upgradeId: "workshop", level: 2 }];
	const project = startGuildUpgrade(guild, "workshop", 5678);
	project.progress = 25;

	const before = structuredClone(guild);
	const duplicate = startGuildUpgrade(guild, "workshop", 9999);

	assert.equal(duplicate, project);
	assert.deepEqual(guild, before);
});

test("completion carries excess work, retains upgrade surplus, and generates quests beyond the catalog", () => {
	const guild = createGuildState("server", 0, "Test");
	guild.activeQuest!.progress = guild.activeQuest!.target - 10;
	startGuildUpgrade(guild, "workshop");
	guild.activeProject!.progress = 90;
	advanceGuild(guild, [{ userId: "222", elapsedMs: 1000, contributionPoints: 30 }], 1000);
	assert.equal(guild.completedQuestCount, 1);
	assert.equal(guild.activeQuest!.progress, 20);
	assert.equal(guild.activeQuest!.startedAtMs, 1000);
	assert.equal(guild.activeProject, null);
	assert.equal(guild.upgrades[0]?.level, 1);
	assert.equal(guild.upgradeCarry, 20);
	assert.equal(guild.totalContributionEarned, 30);
	guild.lastSimulatedAtMs = 1000;
	startGuildUpgrade(guild, "workshop");
	advanceGuild(guild, [], 0);
	assert.equal(guild.activeProject!.progress, 20);
	assert.equal(guild.totalContributionEarned, 30);
	const other = createGuildState("server", 0, "Test");
	for (const state of [guild, other]) {
		state.completedQuestCount = 99;
		state.activeQuest!.progress = state.activeQuest!.target;
		advanceGuild(state, [], 0);
	}
	assert.equal(guild.completedQuestCount, 100);
	assert.equal(guild.activeQuest!.definitionId, "generated-101");
	assert.equal(guild.activeQuest!.name, other.activeQuest!.name);
	assert.equal(guild.totalContributionEarned, 30);
});

test("invalid lifetime totals and overflowing work cannot overwrite guild progress", () => {
	for (const total of [-1, NaN, Infinity, Number.MAX_VALUE]) {
		const guild = createGuildState("server", 0, "Test");
		guild.totalContributionEarned = total;
		const before = structuredClone(guild);
		assert.throws(() => advanceGuild(guild, [{ userId: "222", elapsedMs: 1, contributionPoints: Number.MAX_VALUE }], 1), RangeError);
		assert.deepEqual(guild, before);
	}
});
