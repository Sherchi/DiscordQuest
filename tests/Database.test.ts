import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { characters, guilds, sessions, users } from "@discordquest/database";
import { makeSave } from "./helpers";

function sqlState(code: string) {
	return (error: unknown) => error instanceof Error && error.cause instanceof Error &&
		"code" in error.cause && error.cause.code === code;
}

test("initial migrations isolate characters by guild and preserve existing rows on rerun", async t => {
	const client = new PGlite();
	t.after(() => client.close());
	const db = drizzle(client);
	const migrations = { migrationsFolder: join(__dirname, "../packages/database/migrations") };
	await migrate(db, migrations);
	const userId = "1234567890123456789";
	const lastSimulatedAtMs = 1750000000000;
	const progress = {
		completedQuestCount: 0, activeQuest: null, upgrades: [], activeProject: null,
		questCarry: 0, upgradeCarry: 0,
	};
	await db.insert(users).values({ userId });
	await db.insert(sessions).values({ userId, tokenHash: "test", expiresAt: new Date() });
	for (const guildId of ["one", "two"]) {
		await db.insert(guilds).values({
			guildId, guildName: guildId, guildLevel: 1, lastSimulatedAtMs, progress,
		});
	}
	const { character } = makeSave("database", lastSimulatedAtMs);
	const row = { userId, guildId: "one", character, lastSimulatedAtMs };
	await db.insert(characters).values(row);
	await assert.rejects(db.insert(characters).values(row).execute(), sqlState("23505"));
	await assert.rejects(db.insert(characters).values({ ...row, userId: "missing" }).execute(), sqlState("23503"));
	await db.insert(characters).values({ ...row, guildId: "two" });
	await migrate(db, migrations);
	assert.equal((await db.select().from(characters)).length, 2);
	await db.delete(guilds).where(eq(guilds.guildId, "one"));
	const remaining = await db.select().from(characters);
	assert.equal(remaining.length, 1);
	assert.deepEqual(remaining[0], {
		...row, guildId: "two", name: character.Traits.Name, level: character.Traits.Level,
		guildContributionTotal: 0, character: JSON.parse(JSON.stringify(character)),
	});
	assert.equal((await db.select().from(sessions)).length, 1);
	await db.delete(users).where(eq(users.userId, userId));
	assert.deepEqual(await db.select().from(sessions), []);
});
