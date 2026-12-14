import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as embedded } from "drizzle-orm/pglite";
import { migrate as migrateEmbedded } from "drizzle-orm/pglite/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { databaseConnectionUrl } from "@discordquest/config";
import { createPostgresGameRepository } from "@discordquest/database/repository";
import { createCharacterService } from "@discordquest/game/CharacterService";
import { createGuildService } from "@discordquest/game/GuildService";
import { calculateContribution, contributionRate } from "@discordquest/game/GuildProgression";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import type { GameRepository } from "@discordquest/game/storage/GameRepository";

const migrationsFolder = join(__dirname, "../packages/database/migrations");

async function setup(t: TestContext): Promise<() => GameRepository> {
	if (!process.env.TEST_DATABASE_URL) {
		const client = new PGlite();
		t.after(() => client.close());
		const db = embedded(client);
		await migrateEmbedded(db, { migrationsFolder });
		return () => createPostgresGameRepository(db);
	}
	// Drizzle migrations explicitly reference public, so isolate the entire database.
	const connectionString = databaseConnectionUrl({ DEV_DATABASE_URL: process.env.TEST_DATABASE_URL }, "development");
	const admin = new Client({ connectionString });
	await admin.connect();
	const name = "dq_test_" + randomUUID().replaceAll("-", "") + "_dev";
	const url = new URL(connectionString);
	url.pathname = "/" + name;
	try {
		await admin.query(`CREATE DATABASE ${name}`);
	} catch (error) {
		await admin.end();
		throw error;
	}
	const pool = new Pool({ connectionString: url.href });
	t.after(async () => {
		try {
			await pool.end();
			await admin.query(`DROP DATABASE ${name}`);
		} finally { await admin.end(); }
	});
	await migrate(drizzle(pool), { migrationsFolder });
	return () => createPostgresGameRepository(drizzle(pool));
}

test("guild transactions preserve progress across independent callers", async t => {
	const repository = await setup(t);
	const player = { guildId: "111", userId: "222", name: "Hero", race: "Land Squid", class: "Battle-Felon" };
	const { guildId } = player;
	let now = 10000;
	const service = () => createProgressionService({ repository: repository(), now: () => now, newSeed: () => "test" });
	const read = () => repository().withGuildTransaction(guildId, tx => tx.loadSnapshot());
	const bot = createCharacterService(service());
	const dashboard = createGuildService(service());

	await t.test("first initialization and competing creates have one winner", async () => {
		const [a, b] = await Promise.all([service().ensureGuild(guildId, "A"), service().ensureGuild(guildId, "B")]);
		assert.deepEqual(a, b);
		const attempts = await Promise.allSettled([bot.createPlayerCharacter(player), bot.createPlayerCharacter(player)]);
		assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
		const failed = attempts.find(r => r.status === "rejected");
		assert.equal(failed?.reason.code, "CHARACTER_EXISTS");
	});

	await t.test("simultaneous bot and dashboard reads settle the same interval once", async () => {
		const before = await read();
		assert.ok(before);
		const rate = contributionRate(before.characters[player.userId]!.character, before.guild);
		now += 1000;
		const [character, board] = await Promise.all([
			bot.getPlayerCharacter(player), dashboard.getLeaderboard(guildId), service().catchUpGuild(guildId, now),
		]);
		const snapshot = await read();
		assert.ok(snapshot && snapshot.guild.totalContributionEarned > 0);
		assert.equal(snapshot.guild.totalContributionEarned, calculateContribution(player.userId, rate, 1000).contributionPoints);
		assert.equal(snapshot.guild.lastSimulatedAtMs, now);
		assert.deepEqual(character, snapshot.characters[player.userId]?.character);
		assert.equal(board.entries[0]?.contribution, snapshot.guild.totalContributionEarned);
		assert.deepEqual(await read(), snapshot);
	});

	await t.test("concurrent read-modify-write actions retain every change", async () => {
		const before = await read();
		assert.ok(before);
		await Promise.all(Array.from({ length: 6 }, () => service().withCurrentGuild(guildId, ctx => {
			ctx.guild.completedQuestCount++;
		})));
		assert.equal((await read())?.guild.completedQuestCount, before.guild.completedQuestCount + 6);
	});

	await t.test("callback, validation and mid-write SQL failures leave the snapshot intact", async () => {
		const before = await read();
		await assert.rejects(repository().withGuildTransaction(guildId, async tx => {
			const snapshot = await tx.loadSnapshot();
			assert.ok(snapshot);
			snapshot.guild.guildName = "aborted";
			await tx.saveSnapshot(snapshot);
			throw new Error("abort");
		}), /abort/);
		assert.deepEqual(await read(), before);
		await assert.rejects(service().withCurrentGuild(guildId, ctx => {
			ctx.guild.totalContributionEarned = -1;
		}), { code: "CORRUPT_SAVE" });
		assert.deepEqual(await read(), before);
		await assert.rejects(service().withCurrentGuild(guildId, ctx => {
			ctx.guild.guildName = "rolled back";
			// Valid JS integer, but overflows the generated PostgreSQL integer column.
			ctx.characters[player.userId]!.character.Traits.Level = 2 ** 31;
		}), (e: unknown) => e instanceof Error && e.cause instanceof Error &&
			"code" in e.cause && e.cause.code === "22003");
		assert.deepEqual(await read(), before);
	});

	await t.test("removing a character preserves guild totals and other guilds", async () => {
		await service().ensureGuild("other", "Other");
		await bot.createPlayerCharacter({ ...player, guildId: "other" });
		const before = await read();
		await service().withCurrentGuild(guildId, ctx => { delete ctx.characters[player.userId]; });
		const after = await read();
		assert.equal(after?.guild.guildMemberCount, 0);
		assert.equal(after?.guild.totalContributionEarned, before?.guild.totalContributionEarned);
		assert.ok(await bot.getPlayerCharacter({ ...player, guildId: "other" }));
	});
});
