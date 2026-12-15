import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createPostgresGameRepository } from "@discordquest/database/repository";
import { createApi } from "../apps/api/app";
import { createAccess } from "../apps/api/auth";
import { createApiServices } from "../apps/bot/src/GameApi";

test("Discord login, sessions and guild access", async t => {
	const client = new PGlite();
	const db = drizzle(client);
	await migrate(db, { migrationsFolder: join(__dirname, "../packages/database/migrations") });
	const guildId = "111111111111111111";
	const player = "222222222222222222";
	const origin = "https://game.example";
	let now = Date.now();
	let membership = 200;
	let errorCode = 10007;
	let joinedAt: string | null = null;
	let delayed: (() => Promise<Response>) | undefined;
	const send: typeof fetch = async (url, options) => {
		const headers = new Headers(options?.headers);
		if (String(url).endsWith("/oauth2/token")) {
			assert.equal(options?.method, "POST");
			return Response.json({ access_token: (options.body as URLSearchParams).get("code") });
		}
		if (String(url).endsWith("/users/@me")) {
			return Response.json({ id: headers.get("authorization")?.slice(7) });
		}
		if (String(url).endsWith("/users/@me/guilds?limit=200")) {
			assert.match(headers.get("authorization")!, /^Bearer /);
			return Response.json([
				{ id: guildId, name: "Adventurers", permissions: "32" },
				{ id: "444444444444444444", name: "Second server", permissions: "0" },
				{ id: "555555555555555555", name: "Manageable", permissions: "32" },
				{ id: "666666666666666666", name: "Member only", permissions: "0" },
				{ id: "777777777777777777", name: "Owner", owner: true },
				{ id: "888888888888888888", name: "Admin", permissions: "8" },
			]);
		}
		assert.equal(headers.get("authorization"), "Bot test-bot");
		const id = String(url).split("/").pop();
		if (String(url).includes("/guilds/444444444444444444/")) return Response.json({ user: { id } });
		if (delayed) return delayed();
		if (membership === 0) throw new Error("Network unavailable");
		return Response.json(membership === 200 ? { user: { id }, joined_at: joinedAt } : { code: errorCode }, { status: membership });
	};
	const access = createAccess(db, {
		sessionSecret: "s".repeat(32),
		discord: { clientId: "test", clientSecret: "test", redirectUri: origin + "/api/auth/discord/callback", botToken: "test-bot" },
	}, send, () => now);
	const app = await createApi(createPostgresGameRepository(db), "b".repeat(64), access, 150);
	t.after(async () => { await app.close(); await client.close(); });
	await app.listen(0, "127.0.0.1");
	const url = await app.getUrl();
	async function login(id: string) {
		const start = await fetch(url + "/api/auth/discord", { redirect: "manual" });
		const params = new URL(start.headers.get("location")!).searchParams;
		assert.equal(params.get("scope"), "identify guilds");
		const cookie = start.headers.getSetCookie()[0]!.split(";")[0]!;
		const callback = url + "/api/auth/discord/callback?code=" + id + "&state=" + params.get("state");
		assert.equal((await fetch(callback, { redirect: "manual" })).status, 400);
		const complete = await fetch(callback, { redirect: "manual", headers: { cookie } });
		assert.equal(complete.status, 303);
		const session = complete.headers.getSetCookie().find(value => value.includes("dq_session="))!;
		assert.match(session, /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/);
		return session.split(";")[0]!;
	}
	const get = (path: string, cookie: string) => fetch(url + "/api/" + path, { headers: { cookie } });
	const check = "guilds/" + guildId + "/access";
	const cookie = await login(player);
	assert.deepEqual(await (await get("me", cookie)).json(), { userId: player });
	assert.equal((await get(check, cookie)).status, 403);
	const bot = createApiServices("b".repeat(64), url);
	await bot.guilds!.ensureGuild(guildId, "Adventurers");
	assert.equal((await get(check, cookie)).status, 200);
	await bot.characters.createPlayerCharacter({ guildId, userId: player, name: "Mira", race: "Land Squid", class: "Battle-Felon" });
	const path = "guilds/" + guildId + "/dashboard";
	assert.equal((await get(path, "")).status, 401);
	assert.deepEqual(await (await get("me/guilds", cookie)).json(), [{ id: guildId, name: "Guild of Adventurers" }]);
	const snapshot = await (await get(path, cookie)).json() as { guild: { quest: { name: string } } };
	assert.partialDeepStrictEqual(snapshot, { character: { name: "Mira" }, guild: { members: 1 } });
	assert.ok(snapshot.guild.quest.name);
	const other = await login("333333333333333333");
	const guest = await (await get(path + "?userId=" + player, other)).json();
	assert.partialDeepStrictEqual(guest, { character: null, guild: { quest: { name: snapshot.guild.quest.name } } });
	assert.match(JSON.stringify(guest), /Mira/);
	assert.doesNotMatch(JSON.stringify(guest), /equipment|spells|inventory|stats|story|userId/);
	assert.match(JSON.stringify(snapshot), /"HP Max"/);
	assert.doesNotMatch(JSON.stringify(snapshot), /"seed"|"best"/);
	await t.test("dashboard streams require a session and scope messages to the viewer", { timeout: 10000 }, async () => {
		assert.equal((await get(path + "/stream", "")).status, 401);
		const owner = await get(path + "/stream", cookie);
		const visitor = await get(path + "/stream?userId=" + player, other);
		async function message(response: Response) {
			assert.match(response.headers.get("content-type")!, /text\/event-stream/);
			const reader = response.body!.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			try {
				while (true) {
					const { done, value } = await reader.read();
					assert.ok(!done);
					buffer += decoder.decode(value, { stream: true });
					const data = buffer.match(/data: (.+)\n\n/);
					if (data) return JSON.parse(data[1]!);
				}
			} finally { await reader.cancel(); }
		}
		const [mine, theirs] = await Promise.all([message(owner), message(visitor)]);
		assert.partialDeepStrictEqual(mine, { character: { name: "Mira" }, intervalMs: 150 });
		assert.equal(theirs.character, null);
		assert.deepEqual(theirs.guild.rankings.map((r: { userName: string }) => r.userName), ["Mira"]);
		assert.doesNotMatch(JSON.stringify(theirs), /equipment|spells|inventory|stats|story|userId/);
	});
	async function watch(session: string) {
		const response = await fetch(url + "/api/" + path + "/stream", {
			headers: { cookie: session }, signal: AbortSignal.timeout(8000),
		});
		const reader = response.body!.getReader();
		const decoder = new TextDecoder();
		let buffer = "";
		async function next() {
			while (!buffer.includes("\n\n")) {
				const { done, value } = await reader.read();
				assert.ok(!done);
				buffer += decoder.decode(value, { stream: true });
			}
			const end = buffer.indexOf("\n\n");
			const event = buffer.slice(0, end);
			buffer = buffer.slice(end + 2);
			return event;
		}
		assert.match(await next(), /^retry:/);
		assert.match(await next(), /^data: /);
		return async (reason: "out" | "denied") => {
			assert.equal(await next(), "event: revoked\ndata: " + reason);
			assert.ok((await reader.read()).done);
			assert.equal((await get(path + "/stream", session)).status, reason === "out" ? 401 : 403);
		};
	}
	const otherGuild = "444444444444444444";
	await bot.guilds!.ensureGuild(otherGuild, "Other server");
	assert.equal((await get("me/servers", "")).status, 401);
	const overview = await (await get("me/servers", cookie)).json() as {
		servers: { id: string; character: unknown }[];
		invites: { name: string; url: string }[];
	};
	assert.equal(overview.servers.length, 2);
	assert.partialDeepStrictEqual(overview.servers[0], { id: guildId, character: { name: "Mira", level: 1 } });
	assert.partialDeepStrictEqual(overview.servers[1], { id: otherGuild, character: null });
	assert.deepEqual(overview.invites.map(invite => invite.name), ["Manageable", "Owner", "Admin"]);
	assert.equal(new URL(overview.invites[0]!.url).searchParams.get("guild_id"), "555555555555555555");
	assert.doesNotMatch(await (await get("me/servers", other)).text(), /Mira/);
	const hero = { userId: player, name: "Second", race: "Land Squid", class: "Battle-Felon" };
	await bot.characters.createPlayerCharacter({ ...hero, guildId: otherGuild });
	for (const status of [0, 403, 429, 500]) {
		membership = status;
		await assert.rejects(bot.membership!.verify(guildId, player));
	}
	membership = 404;
	errorCode = 10004; // Unknown Guild is not evidence of a player leaving.
	await assert.rejects(bot.membership!.verify(guildId, player));
	errorCode = 10007;
	membership = 503;
	assert.equal((await get(path, cookie)).status, 503);
	assert.equal((await get(check, cookie)).status, 503);
	const before = await bot.guilds!.getLeaderboard(guildId);
	assert.equal(before.entries[0]?.userName, "Mira");
	assert.ok(before.guild.totalContributionEarned > 0);
	membership = 200;
	const departed = await watch(cookie);
	membership = 404;
	await departed("denied");
	const after = await bot.guilds!.getLeaderboard(guildId);
	assert.deepEqual(after.entries, []);
	assert.ok(after.guild.totalContributionEarned >= before.guild.totalContributionEarned);
	assert.equal((await bot.guilds!.getLeaderboard(guildId)).guild.totalContributionEarned, after.guild.totalContributionEarned);
	assert.equal((await bot.characters.getPlayerCharacter({ guildId: otherGuild, userId: player }))?.Traits.Name, "Second");
	assert.equal((await get(path, cookie)).status, 403);
	assert.equal((await get(check, cookie)).status, 403);
	assert.equal((await get("me", cookie)).status, 200);
	membership = 200;
	assert.partialDeepStrictEqual(await (await get(path, cookie)).json(), { character: null });
	await bot.characters.createPlayerCharacter({ ...hero, guildId });
	membership = 404;
	await access.reconcile();
	membership = 200;
	assert.equal(await bot.characters.getPlayerCharacter({ guildId, userId: player }), null);
	const old = await bot.characters.createPlayerCharacter({ ...hero, guildId });
	while (Date.now() <= old.birthstamp) await new Promise(resolve => setTimeout(resolve, 2));
	joinedAt = new Date().toISOString();
	await access.reconcile();
	assert.equal(await bot.characters.getPlayerCharacter({ guildId, userId: player }), null);
	joinedAt = null;
	await bot.characters.createPlayerCharacter({ ...hero, guildId });
	let release!: (response: Response) => void;
	const response = new Promise<Response>(resolve => { release = resolve; });
	let started!: () => void;
	const waiting = new Promise<void>(resolve => { started = resolve; });
	delayed = () => { started(); return response; };
	const scan = access.reconcile();
	await waiting;
	delayed = undefined;
	membership = 404;
	await bot.membership!.verify(guildId, player);
	membership = 200;
	await bot.characters.createPlayerCharacter({ ...hero, name: "Replacement", guildId });
	release(Response.json({ code: 10007 }, { status: 404 }));
	await scan;
	assert.equal((await bot.characters.getPlayerCharacter({ guildId, userId: player }))?.Traits.Name, "Replacement");
	const suspended = await watch(cookie);
	await bot.suspendGuild!(guildId);
	await suspended("denied");
	const paused = await (await get("me/servers", cookie)).json() as typeof overview;
	assert.deepEqual(paused.servers.map(row => row.id), [otherGuild]);
	assert.equal(paused.invites[0]?.name, "Adventurers");
	assert.equal((await get(path, cookie)).status, 403);
	assert.equal((await get(check, cookie)).status, 403);
	await bot.guilds!.ensureGuild(guildId, "Adventurers");
	assert.equal((await get(path, cookie)).status, 200);
	const logout = (site: string) => fetch(url + "/api/auth/logout", { method: "POST", headers: { cookie, origin: site } });
	assert.equal((await logout("https://other.example")).status, 403);
	const loggedOut = await watch(cookie);
	assert.equal((await logout(origin)).status, 204);
	await loggedOut("out");
	assert.equal((await get("me", cookie)).status, 401);
	const expiring = await login(player);
	const expired = await watch(expiring);
	now += 30 * 86400 * 1000;
	await expired("out");
	assert.equal((await get("me", expiring)).status, 401);
});
