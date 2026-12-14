import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { createGameRepository, type GuildRecords } from "@discordquest/game/storage/GameRepository";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import { createCharacterService } from "@discordquest/game/CharacterService";
import { createGuildService } from "@discordquest/game/GuildService";
import { createGuildState } from "@discordquest/game/GuildProgression";
import { buildGuildPages, buildLeaderboardPages } from "../apps/bot/src/Views";
import { GameError } from "@discordquest/game/Error";
import { temporarySave } from "./helpers";

const input = { guildId: "111", userId: "222", name: "Darwin", race: "Land Squid", class: "Battle-Felon" };

function app(directory: string, clock: { value: number }) {
	const repository = createGameRepository(directory);
	const progression = createProgressionService({ repository, now: () => clock.value, newSeed: () => "leaderboard", budgetMs: 10_000 });
	return { repository, progression, characters: createCharacterService(progression), guilds: createGuildService(progression) };
}

async function readRecords(directory: string): Promise<GuildRecords> {
	return JSON.parse(await readFile(resolve(directory, ".guilds", "111.json"), "utf8"));
}

test("guild lifetime counts parallel quest/project work once across concurrent reads and restart", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 0 };
	let services = app(directory, clock);
	await services.guilds.ensureGuild("111", "Test");
	await services.characters.createPlayerCharacter(input);
	await services.characters.createPlayerCharacter({ ...input, userId: "333", name: "Mira" });
	await services.guilds.startUpgrade(input, "workshop");
	clock.value = 3_600_000;
	await Promise.all(Array.from({ length: 12 }, (_, i) => i % 2 ? services.guilds.getLeaderboard("111") : services.guilds.getGuild("111")));
	const snapshot = await services.guilds.getGuild("111");
	const total = snapshot.guild.totalContributionEarned;
	assert.ok(total > 0);
	assert.ok(Math.abs(total - snapshot.members.reduce((sum, member) => sum + member.contribution, 0)) < 1e-8);
	assert.equal(snapshot.guild.activeQuest!.progress, total);
	assert.equal(snapshot.guild.activeProject!.progress, total);
	const records = await readRecords(directory);
	assert.equal(records.schemaVersion, 2);
	assert.equal(records.guild.schemaVersion, 2);
	assert.equal(records.characters["222"]!.schemaVersion, 1);
	const bytes = await readFile(resolve(directory, ".guilds", "111.json"), "utf8");
	services = app(directory, clock);
	await services.characters.getPlayerCharacter(input);
	await services.guilds.getLeaderboard("111");
	assert.equal(await readFile(resolve(directory, ".guilds", "111.json"), "utf8"), bytes);
});

test("character removal and recreation never erase permanent guild contribution", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 0 };
	let services = app(directory, clock);
	await services.guilds.ensureGuild("111", "Test");
	await services.characters.createPlayerCharacter(input);
	await services.characters.createPlayerCharacter({ ...input, userId: "333", name: "Mira" });
	clock.value = 3_600_000;
	const before = await services.guilds.getGuild("111");
	const removedContribution = before.members.find((member) => member.userId === "222")!.contribution;
	await services.progression.withCurrentGuild("111", (context) => { delete context.characters["222"]; });
	const after = await services.guilds.getLeaderboard("111");
	assert.equal(after.guild.totalContributionEarned, before.guild.totalContributionEarned);
	assert.deepEqual(after.entries.map((entry) => entry.userId), ["333"]);
	await services.characters.createPlayerCharacter({ ...input, name: "New Hero" });
	assert.equal((await services.guilds.getLeaderboard("111")).entries.find((entry) => entry.userId === "222")!.contribution, 0);
	services = app(directory, clock);
	assert.equal((await services.guilds.ensureGuild("111", "Changed name")).totalContributionEarned, before.guild.totalContributionEarned);
	clock.value += 3_600_000;
	const resumed = await services.guilds.getGuild("111");
	assert.ok(resumed.guild.totalContributionEarned > before.guild.totalContributionEarned);
	const currentMembers = resumed.members.reduce((sum, member) => sum + member.contribution, 0);
	assert.ok(Math.abs(resumed.guild.totalContributionEarned - currentMembers - removedContribution) < 1e-8);
});

test("leaderboards rank earned contribution with stable ties and isolate server guilds", async (t) => {
	const { directory } = await temporarySave(t);
	const services = app(directory, { value: 0 });
	await services.guilds.ensureGuild("111", "Test");
	for (const id of ["u300", "u200", "u100", "u400"]) await services.characters.createPlayerCharacter({ ...input, userId: id, name: id });
	await services.progression.withCurrentGuild("111", (context) => {
		for (const [id, amount] of [["u300", 30], ["u200", 100], ["u100", 100], ["u400", 0]] as const) context.characters[id]!.guildContributionTotal = amount;
		context.guild.totalContributionEarned = 230;
	});
	const before = await readRecords(directory);
	const board = await services.guilds.getLeaderboard("111");
	assert.deepEqual(board.entries.map((entry) => [entry.rank, entry.userId, entry.contribution]), [[1, "u100", 100], [1, "u200", 100], [3, "u300", 30], [4, "u400", 0]]);
	board.entries[0]!.contribution = 999;
	board.guild.totalContributionEarned = 0;
	assert.deepEqual(await readRecords(directory), before);
	await services.guilds.ensureGuild("999", "Elsewhere");
	await services.characters.createPlayerCharacter({ ...input, guildId: "999", userId: "u100" });
	assert.equal((await services.guilds.getLeaderboard("999")).entries.length, 1);
	assert.equal((await services.guilds.getLeaderboard("111")).guild.totalContributionEarned, 230);
});

test("version 1 guild saves migrate once from recorded member totals without resetting any state", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 0 };
	let services = app(directory, clock);
	await services.guilds.ensureGuild("111", "Original Name");
	await services.characters.createPlayerCharacter(input);
	await services.characters.createPlayerCharacter({ ...input, userId: "333", name: "Mira" });
	const path = resolve(directory, ".guilds", "111.json");
	const legacy = JSON.parse(await readFile(path, "utf8"));
	legacy.schemaVersion = 1;
	legacy.guild.schemaVersion = 1;
	delete legacy.guild.totalContributionEarned;
	legacy.characters["222"].guildContributionTotal = 7.5;
	legacy.characters["333"].guildContributionTotal = 12.25;
	await writeFile(path, JSON.stringify(legacy));
	services = app(directory, clock);
	const guild = await services.guilds.ensureGuild("111", "Should not rename");
	assert.equal(guild.totalContributionEarned, 19.75);
	assert.equal(guild.guildName, "Guild of Original Name");
	const migrated = await readRecords(directory);
	assert.equal(migrated.schemaVersion, 2);
	assert.deepEqual(migrated.characters, legacy.characters);
	const { schemaVersion, totalContributionEarned, ...rest } = migrated.guild;
	assert.equal(schemaVersion, 2);
	assert.equal(totalContributionEarned, 19.75);
	const { schemaVersion: oldVersion, ...oldRest } = legacy.guild;
	assert.equal(oldVersion, 1);
	assert.deepEqual(rest, oldRest);
	for (let i = 0; i < 3; i++) await services.guilds.getLeaderboard("111");
	assert.equal((await services.guilds.getGuild("111")).guild.totalContributionEarned, 19.75);
	await services.progression.withCurrentGuild("111", (context) => { delete context.characters["222"]; });
	services = app(directory, clock);
	assert.equal((await services.guilds.ensureGuild("111", "Test")).totalContributionEarned, 19.75);
	clock.value = 60_000;
	assert.ok((await services.guilds.getGuild("111")).guild.totalContributionEarned > 19.75);
});

test("failed migration transactions and malformed totals leave the original save untouched", async (t) => {
	const { directory } = await temporarySave(t);
	const services = app(directory, { value: 0 });
	await services.guilds.ensureGuild("111", "Test");
	await services.characters.createPlayerCharacter(input);
	const path = resolve(directory, ".guilds", "111.json");
	const original = JSON.parse(await readFile(path, "utf8"));
	const legacy = structuredClone(original);
	legacy.schemaVersion = legacy.guild.schemaVersion = 1;
	delete legacy.guild.totalContributionEarned;
	await writeFile(path, JSON.stringify(legacy));
	const legacyBytes = await readFile(path, "utf8");
	await assert.rejects(services.repository.withGuildTransaction("111", async (tx) => {
		await tx.loadSnapshot();
		throw new Error("Injected migration rollback");
	}));
	assert.equal(await readFile(path, "utf8"), legacyBytes);
	for (const invalid of [undefined, -1, null, "100"]) {
		const malformed = structuredClone(original);
		if (invalid === undefined) delete malformed.guild.totalContributionEarned;
		else malformed.guild.totalContributionEarned = invalid;
		const bytes = JSON.stringify(malformed);
		await writeFile(path, bytes);
		await assert.rejects(services.guilds.getGuild("111"), (error: unknown) => error instanceof GameError && error.code === "CORRUPT_SAVE");
		assert.equal(await readFile(path, "utf8"), bytes);
	}
	const future = structuredClone(original);
	future.schemaVersion = future.guild.schemaVersion = 3;
	await writeFile(path, JSON.stringify(future));
	await assert.rejects(services.guilds.ensureGuild("111", "Test"), (error: unknown) => error instanceof GameError && error.code === "CORRUPT_SAVE");
	assert.equal(await readFile(path, "utf8"), JSON.stringify(future));
	const overflow = structuredClone(legacy);
	overflow.guild.guildMemberCount = 2;
	overflow.characters["222"].guildContributionTotal = Number.MAX_VALUE;
	overflow.characters["333"] = { ...structuredClone(overflow.characters["222"]), userId: "333" };
	const bytes = JSON.stringify(overflow);
	await writeFile(path, bytes);
	await assert.rejects(services.guilds.getGuild("111"), (error: unknown) => error instanceof GameError && error.code === "CORRUPT_SAVE");
	assert.equal(await readFile(path, "utf8"), bytes);
});

test("leaderboard and guild pages retain all entries, fit Discord limits, and handle empty guilds", () => {
	const guild = createGuildState("111", 0, "Test");
	guild.totalContributionEarned = 5000.5;
	const entries = Array.from({ length: 150 }, (_, i) => ({
		rank: i + 1, userId: String(i + 222), userName: `UniqueCharacter${i} ` + "x".repeat(60),
		userLevel: 10, userRace: "Land Squid", userClass: "Battle-Felon", contribution: 150 - i,
	}));
	const snapshot = { guild, entries, contributionPerHour: 10, serverTimeMs: 0 };
	const before = structuredClone(snapshot);
	const pages = buildLeaderboardPages(snapshot);
	assert.ok(pages.length > 1);
	assert.match(pages.flatMap((page) => page.fields!.map((field) => field.value)).join(""), /UniqueCharacter149/);
	for (const page of pages) {
		assert.ok(page.fields!.every((field) => field.value.length <= 1024));
		assert.ok([page.title ?? "", page.description ?? "", ...page.fields!.flatMap((field) => [field.name, field.value])].reduce((sum, value) => sum + value.length, 0) <= 5700);
	}
	assert.deepEqual(snapshot, before);
	const empty = buildLeaderboardPages({ ...snapshot, entries: [] });
	assert.equal(empty.length, 1);
	assert.match(empty[0]!.fields![0]!.value, /No characters yet/);
	assert.ok(buildGuildPages({ guild, members: [], contributionPerHour: 10, serverTimeMs: 0, pending: false })[0]!.fields!.some((field) => field.name === "Guild lifetime contribution" && field.value.includes("5,000.5")));
});
