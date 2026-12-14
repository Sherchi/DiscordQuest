import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { createGameRepository } from "@discordquest/game/storage/GameRepository";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import { createCharacterService } from "@discordquest/game/CharacterService";
import { createGuildService } from "@discordquest/game/GuildService";
import { saveCharacter } from "@discordquest/game/SaveLoad";
import { GameError } from "@discordquest/game/Error";
import { makeSave, temporarySave } from "./helpers";

const input = { guildId: "111", userId: "222", name: "Darwin", race: "Land Squid", class: "Battle-Felon" };

function services(directory: string, clock: { value: number }, maxSteps = 10_000, requestBudgetMs = 5_000) {
	const repository = createGameRepository(directory);
	const progression = createProgressionService({ repository, now: () => clock.value, newSeed: () => "guild-test", maxSteps, budgetMs: 10_000, requestBudgetMs });
	return { repository, progression, characters: createCharacterService(progression), guilds: createGuildService(progression) };
}

test("guild initialization is idempotent and concurrent character creation cannot overwrite", async (t) => {
	const { directory } = await temporarySave(t);
	const app = services(directory, { value: 1000 });
	await Promise.all(Array.from({ length: 4 }, () => app.guilds.ensureGuild("111", "Test Server")));
	assert.equal((await app.guilds.ensureGuild("111", "Changed Name")).guildName, "Guild of Test Server");
	const results = await Promise.allSettled([app.characters.createPlayerCharacter(input), app.characters.createPlayerCharacter({ ...input, name: "Replacement" })]);
	assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
	assert.equal((await app.characters.getPlayerCharacter(input))?.Traits.Name, "Darwin");
	assert.equal((await app.guilds.getGuild("111")).members.length, 1);
});

test("both character and guild reads advance unviewed members exactly once across restart", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 1000 };
	let app = services(directory, clock);
	await app.guilds.ensureGuild("111", "Test");
	await app.characters.createPlayerCharacter(input);
	await app.characters.createPlayerCharacter({ ...input, userId: "333", name: "Mira" });
	clock.value += 3_600_000;
	await app.characters.getPlayerCharacter(input);
	const before = await app.guilds.getGuild("111");
	assert.ok(before.members.every((member) => member.contribution > 0));
	assert.equal(before.guild.lastSimulatedAtMs, clock.value);
	const path = resolve(directory, ".guilds", "111.json");
	const saved = JSON.parse(await readFile(path, "utf8"));
	assert.ok(saved.characters["333"].character.tasks > 0);
	app = services(directory, clock);
	await Promise.all([app.characters.getPlayerCharacter(input), app.guilds.getGuild("111")]);
	assert.deepEqual(await app.guilds.getGuild("111"), before);
	assert.equal(saved.characters["222"].lastSimulatedAtMs, saved.characters["333"].lastSimulatedAtMs);
});

test("current character files import once with identities preserved and no retroactive guild credit", async (t) => {
	const { directory } = await temporarySave(t);
	const source = resolve(directory, "111", "222.json");
	const save = makeSave("existing-player", 1000);
	await saveCharacter(source, save);
	const bytes = await readFile(source, "utf8");
	const app = services(directory, { value: 61_000 });
	await app.guilds.ensureGuild("111", "Test");
	const snapshot = await app.guilds.getGuild("111");
	assert.equal(snapshot.members[0]?.contribution, 0);
	assert.equal((await app.characters.getPlayerCharacter(input))?.birthstamp, save.character.birthstamp);
	assert.equal(await readFile(source, "utf8"), bytes);
	assert.equal(snapshot.guild.activeQuest?.progress, 0);
});

test("project start requires registration and first-rank projects finish while quest work continues", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 0 };
	const app = services(directory, clock);
	await app.guilds.ensureGuild("111", "Test");
	await assert.rejects(app.guilds.startUpgrade(input, "workshop"), (e: unknown) => e instanceof GameError && e.code === "FORBIDDEN");
	await app.characters.createPlayerCharacter(input);
	await app.progression.withCurrentGuild("111", (context) => {
		for (const stat of ["STR", "CON", "DEX", "INT", "WIS", "CHA"] as const) context.characters["222"]!.character.Stats[stat] = 1000;
	});
	assert.equal((await app.guilds.startUpgrade(input, "workshop")).guild.activeProject?.targetLevel, 1);
	clock.value = 3_600_000;
	const completed = await app.guilds.getGuild("111");
	assert.equal(completed.guild.activeProject, null);
	assert.equal(completed.guild.upgrades[0]?.level, 1);
	assert.ok(completed.guild.activeQuest!.progress > 0);
	assert.ok(completed.guild.upgradeCarry >= 0);
});

test("partial catch-up commits before UPDATING and never runs the requested action on stale state", async (t) => {
	const { directory } = await temporarySave(t);
	const clock = { value: 0 };
	const app = services(directory, clock, 1, 0);
	await app.guilds.ensureGuild("111", "Test");
	await app.characters.createPlayerCharacter(input);
	clock.value = 10_000;
	let actions = 0;
	await assert.rejects(app.progression.withCurrentGuild("111", () => { actions++; }), (e: unknown) => e instanceof GameError && e.code === "UPDATING");
	assert.equal(actions, 0);
	const after = JSON.parse(await readFile(resolve(directory, ".guilds", "111.json"), "utf8"));
	assert.ok(after.guild.lastSimulatedAtMs > 0 && after.guild.lastSimulatedAtMs < clock.value);
	assert.ok(after.guild.totalContributionEarned > 0);
	for (let i = 0; i < 20; i++) if (!(await app.progression.catchUpGuild("111", clock.value)).pending) break;
	assert.equal((await app.progression.catchUpGuild("111", clock.value)).pending, false);
	clock.value = 0;
	assert.equal((await app.guilds.getGuild("111")).guild.lastSimulatedAtMs, 10_000);
});

test("one request drains multiple chunks to a fixed target and executes its action only once", async (t) => {
	const { directory } = await temporarySave(t);
	const base = createGameRepository(directory);
	let commits = 0;
	const repository: typeof base = {
		withGuildTransaction: (guildId, action) => base.withGuildTransaction(guildId, (tx) => action({
			...tx,
			async saveSnapshot(records) { commits++; await tx.saveSnapshot(records); },
		})),
	};
	let clock = 0;
	let clockReads = 0;
	const progression = createProgressionService({ repository, now: () => { clockReads++; return clock; },
		newSeed: () => "guild-test", maxSteps: 1, requestBudgetMs: 10_000 });
	const characters = createCharacterService(progression);
	await progression.ensureGuild("111", "Test");
	await characters.createPlayerCharacter(input);
	await characters.createPlayerCharacter({ ...input, userId: "333", name: "Mira" });
	clock = 60_000;
	commits = 0;
	const beforeReads = clockReads;
	let actions = 0;
	const result = await progression.withCurrentGuild("111", (context) => {
		actions++;
		assert.equal(context.guild.lastSimulatedAtMs, 60_000);
		assert.ok(Object.values(context.characters).every((member) => member.lastSimulatedAtMs === 60_000));
		return "ready";
	});
	assert.equal(result, "ready");
	assert.ok(commits > 1);
	assert.equal(clockReads - beforeReads, 1);
	assert.equal(actions, 1);
	const stored = JSON.parse(await readFile(resolve(directory, ".guilds", "111.json"), "utf8"));
	assert.ok(Object.values(stored.characters).every((member) => (member as { guildContributionTotal: number }).guildContributionTotal > 0));
	const beforeRepeat = await readFile(resolve(directory, ".guilds", "111.json"), "utf8");
	await characters.getPlayerCharacter(input);
	assert.equal(await readFile(resolve(directory, ".guilds", "111.json"), "utf8"), beforeRepeat);
});

test("failed snapshot actions roll back all changes and corrupt saves are preserved", async (t) => {
	const { directory } = await temporarySave(t);
	const app = services(directory, { value: 0 });
	await app.guilds.ensureGuild("111", "Test");
	const path = resolve(directory, ".guilds", "111.json");
	const before = await readFile(path, "utf8");
	await assert.rejects(app.repository.withGuildTransaction("111", async (tx) => {
		const records = (await tx.loadSnapshot())!;
		records.guild.guildName = "Lost mutation";
		await tx.saveSnapshot(records);
		throw new Error("Injected failure");
	}));
	assert.equal(await readFile(path, "utf8"), before);
	await writeFile(path, "{broken");
	await assert.rejects(app.guilds.getGuild("111"), (e: unknown) => e instanceof GameError && e.code === "CORRUPT_SAVE");
	assert.equal(await readFile(path, "utf8"), "{broken");
});

test("rate-changing quest completions agree across large and partitioned catch-up", async (t) => {
	const { directory } = await temporarySave(t);
	const clocks = [{ value: 0 }, { value: 0 }];
	const apps = clocks.map((clock, index) => services(resolve(directory, String(index)), clock, 100_000));
	for (const app of apps) {
		await app.guilds.ensureGuild("111", "Test");
		await app.characters.createPlayerCharacter(input);
		await app.progression.withCurrentGuild("111", (context) => {
			for (const stat of ["STR", "CON", "DEX", "INT", "WIS", "CHA"] as const) context.characters["222"]!.character.Stats[stat] = 1000;
			context.guild.activeQuest!.target = 10;
		});
	}
	clocks[0]!.value = 3_600_000;
	const whole = await apps[0]!.guilds.getGuild("111");
	for (let i = 1; i <= 12; i++) {
		clocks[1]!.value = i * 300_000;
		await apps[1]!.guilds.getGuild("111");
	}
	const split = await apps[1]!.guilds.getGuild("111");
	assert.equal(whole.guild.guildLevel, 2);
	assert.equal(split.guild.guildLevel, 2);
	assert.ok(Math.abs(whole.guild.activeQuest!.progress - split.guild.activeQuest!.progress) < 1e-8);
	assert.ok(Math.abs(whole.members[0]!.contribution - split.members[0]!.contribution) < 1e-8);
	assert.ok(Math.abs(whole.guild.totalContributionEarned - split.guild.totalContributionEarned) < 1e-8);
	assert.deepEqual(await apps[0]!.characters.getPlayerCharacter(input), await apps[1]!.characters.getPlayerCharacter(input));
});
