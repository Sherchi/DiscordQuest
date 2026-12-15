import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createPostgresGameRepository } from "@discordquest/database/repository";
import { createApi } from "../apps/api/app";

test("Discord bot game API", async t => {
	const client = new PGlite();
	t.after(() => client.close());
	const db = drizzle(client);
	await migrate(db, { migrationsFolder: join(__dirname, "../packages/database/migrations") });
	const token = "a".repeat(64);
	const app = await createApi(createPostgresGameRepository(db), token);
	await app.listen(0, "127.0.0.1");
	t.after(() => app.close());
	const url = await app.getUrl();
	const guild = "/internal/bot/guilds/123456789012345678";
	const auth = { authorization: "Bearer " + token };
	const player = guild + "/characters/234567890123456789";
	const post = (path: string, body: unknown, headers: Record<string, string> = auth) =>
		fetch(url + path, {
			method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body),
		});
	const init = (headers: Record<string, string>) => fetch(url + guild, {
		method: "PUT", headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify({ serverName: "Test" }),
	});
	await t.test("only the bot can initialize a guild", async () => {
		assert.equal((await fetch(url + "/api/health")).status, 200);
		assert.equal((await init({})).status, 401);
		assert.equal((await init({ authorization: "Bearer " + "b".repeat(64) })).status, 401);
		assert.equal((await init({ ...auth, origin: "http://localhost:5173" })).status, 403);
		const response = await init(auth);
		assert.equal(response.status, 200);
		assert.partialDeepStrictEqual(await response.json(), { guildName: "Guild of Test" });
	});
	await t.test("only valid character requests persist and duplicates preserve the first character", async () => {
		const hero = { name: "Mira", race: "Land Squid", class: "Battle-Felon" };
		assert.equal((await post(player, hero, {})).status, 401);
		assert.equal((await post(player, hero, { ...auth, "sec-fetch-site": "same-origin" })).status, 403);
		assert.equal((await post(player.replace("/internal", "/api"), hero)).status, 404);
		assert.equal((await post(player, { ...hero, userId: "unexpected" })).status, 400);
		assert.equal((await post(player, { ...hero, race: "unknown" })).status, 400);
		assert.equal((await post(guild + "/characters/bad", hero)).status, 400);
		const result = await post(player, hero);
		assert.equal(result.status, 201);
		const duplicate = await post(player, { ...hero, name: "Other" });
		assert.equal(duplicate.status, 409);
		assert.deepEqual(await duplicate.json(), { code: "CHARACTER_EXISTS" });
		assert.equal((await fetch(url + player)).status, 401);
		const saved = await fetch(url + player, { headers: auth });
		assert.partialDeepStrictEqual(await saved.json(), { character: { Traits: { Name: "Mira" } } });
	});
	await t.test("guild, leaderboard and project requests share the same guild", async () => {
		const upgrade = player + "/upgrades";
		const project = { upgradeId: "workshop" };
		assert.equal((await post(upgrade, project, {})).status, 401);
		assert.equal((await post(upgrade, { upgradeId: "unknown" })).status, 400);
		assert.equal((await post(upgrade.replace("234567890123456789", "345678901234567890"), project)).status, 403);
		assert.equal((await post(upgrade, project)).status, 201);
		assert.equal((await post(upgrade, project)).status, 201);
		assert.equal((await post(upgrade, { upgradeId: "tavern" })).status, 409);
		const snapshot = await fetch(url + guild, { headers: auth });
		assert.partialDeepStrictEqual(await snapshot.json(), { guild: { guildMemberCount: 1, activeProject: project } });
		const board = await fetch(url + guild + "/leaderboard", { headers: auth });
		assert.partialDeepStrictEqual(await board.json(), { entries: [{ userName: "Mira", rank: 1 }] });
	});
});
