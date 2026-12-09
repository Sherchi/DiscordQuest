import assert from "node:assert/strict";
import test from "node:test";
import type { PrimeStat } from "../game/CharacterState";
import {
	createGuildState, contributionRate, guildContributionRate,
	calculateContribution, purchaseGuildUpgrade,
} from "../game/GuildProgression";
import { getQuestCost } from "../game/GuildQuestData";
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
