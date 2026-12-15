import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { test, type TestContext } from "node:test";
import {
	Client,
	Events,
	MessageFlags,
	type AutocompleteInteraction,
	type ChatInputCommandInteraction,
	type APIEmbed,
	type ClientApplication,
	type Guild,
	type PartialGuildMember,
	type ButtonInteraction,
} from "discord.js";
import { buildCommandDefinitions, handleAutocomplete, handleCommand, registerCommands, type CommandDefinition, handleButton } from "../apps/bot/src/Commands";
import { startBot, stopBot, type BotServices } from "../apps/bot/src/Bot";
import { loadConfig } from "../apps/bot/config";
import { createPlayerCharacter, getPlayerCharacter } from "@discordquest/game/CharacterService";
import { setImmediate as nextTurn } from "node:timers/promises";
import { buildCharacterEmbed, buildCharacterPages } from "../apps/bot/src/Views";
import { loadCharacter } from "@discordquest/game/SaveLoad";
import { createGameRepository } from "@discordquest/game/storage/GameRepository";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import { createCharacterService } from "@discordquest/game/CharacterService";
import { createGuildService } from "@discordquest/game/GuildService";
import { createGuildState } from "@discordquest/game/GuildProgression";
import { makeSave, temporarySave } from "./helpers";
import { createApiServices } from "../apps/bot/src/GameApi";
import { createApi } from "../apps/api/app";
import { createPostgresGameRepository } from "@discordquest/database/repository";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

test("development bot previews commands offline without a development token", () => {
	const preview = spawnSync(process.execPath, ["--import", "tsx", "apps/bot/main.ts", "--preview"], {
		cwd: resolve(__dirname, ".."),
		env: { ...process.env, DEV_DISCORD_TOKEN: "", DISCORD_TOKEN: "" },
		encoding: "utf8", timeout: 10_000,
	});
	assert.equal(preview.status, 0, preview.stderr);
	assert.match(preview.stdout, /Offline bot preview.*\/create.*\/guild/);
});

interface Reply {
	content?: string;
	embeds?: APIEmbed[];
	flags?: number;
	components?: { toJSON(): { components: { custom_id?: string }[] } }[];
	allowedMentions?: { parse: string[] };
}

function command(name: string, values: Record<string, string> = {}, guildId: string | null = "111", userId = "222") {
	const messages: Reply[] = [];
	const mock = {
		commandName: name,
		isChatInputCommand: () => true,
		isAutocomplete: () => false,
		guildId,
		user: { id: userId },
		deferred: false,
		deferFlags: undefined as number | undefined,
		replied: false,
		options: {
			getString(key: string, required = false) {
				const value = values[key];
				if (required && value === undefined) throw new Error(`Missing test option ${key}`);
				return value ?? null;
			},
		},
		async deferReply(options?: { flags?: number }) { mock.deferred = true; mock.deferFlags = options?.flags; },
		async reply(payload: Reply) { mock.replied = true; messages.push(payload); },
		async editReply(payload: Reply) { mock.replied = true; messages.push(payload); return { id: "test-message" }; },
	};
	return { interaction: mock as unknown as ChatInputCommandInteraction, messages, mock };
}

function boundServices(directory: string): BotServices {
	return {
		characters: {
			createPlayerCharacter: (options) => createPlayerCharacter(options, directory),
			getPlayerCharacter: (player) => getPlayerCharacter(player, directory),
		},
	};
}

test("command definitions expose all six commands with race/class autocomplete", () => {
	const definitions = buildCommandDefinitions();
	assert.deepEqual(definitions.map(command => command.name), ["create", "character", "guild", "leaderboard", "upgrade", "help"]);
	const options = definitions[0]?.options;
	assert.ok(options);
	assert.deepEqual(options.map(option => option.name), ["name", "race", "class"]);
	assert.ok(options.every(option => option.required));
	assert.equal((options[1] as { autocomplete?: boolean }).autocomplete, true);
	assert.equal((options[2] as { autocomplete?: boolean }).autocomplete, true);
});

test("registration upserts the application commands using the ready SDK client", async () => {
	const calls: CommandDefinition[] = [];
	const client = {
		isReady: () => true,
		application: { commands: {
			async create(definition: CommandDefinition) { calls.push(definition); },
			async set() { throw new Error("Must preserve unrelated commands"); },
		} },
	} as unknown as Client;
	const definitions = buildCommandDefinitions();
	await registerCommands(client, definitions);
	assert.deepEqual(calls, definitions);
	assert.deepEqual(calls.map(definition => definition.name), ["create", "character", "guild", "leaderboard", "upgrade", "help"]);
});

test("create derives ownership from Discord and defers before doing service work", async () => {
	const request = command("create", { name: " Darwin ", race: "land squid", class: "battle-felon", userId: "spoofed", guildId: "spoofed" });
	const calls: unknown[] = [];
	const service: BotServices["characters"] = {
		async createPlayerCharacter(options) {
			assert.equal(request.mock.deferred, true);
			calls.push(options);
			return makeSave().character;
		},
		async getPlayerCharacter() { throw new Error("Unexpected retrieval"); },
	};
	await handleCommand(request.interaction, { characters: service });
	assert.deepEqual(calls, [{ guildId: "111", userId: "222", name: "Darwin", race: "Land Squid", class: "Battle-Felon" }]);
	assert.equal(request.messages.at(-1)?.embeds?.length, 1);
	assert.deepEqual(request.messages.at(-1)?.allowedMentions, { parse: [] });
});

test("real command handlers create, preserve, and retrieve separate player saves", async t => {
	const { directory } = await temporarySave(t);
	const input = { name: "Darwin", race: "Land Squid", class: "Battle-Felon" };
	const create = command("create", input);
	await handleCommand(create.interaction, boundServices(directory));
	const file = resolve(directory, "111", "222.json");
	const original = await loadCharacter(file);
	assert.ok(original);
	assert.equal(original.character.Traits.Name, "Darwin");
	const beforeDuplicate = await readFile(file, "utf8");
	const duplicate = command("create", { ...input, name: "Replacement" });
	await handleCommand(duplicate.interaction, boundServices(directory));
	assert.match(duplicate.messages.at(-1)?.content ?? "", /already have a character/);
	assert.equal(await readFile(file, "utf8"), beforeDuplicate);
	const second = command("create", { ...input, name: "Mira" }, "111", "333");
	await handleCommand(second.interaction, boundServices(directory));
	assert.equal((await loadCharacter(resolve(directory, "111", "333.json")))?.character.Traits.Name, "Mira");
	const read = command("character");
	await handleCommand(read.interaction, boundServices(directory));
	assert.match(read.messages.at(-1)?.embeds?.[0]?.title ?? "", /Darwin/);
	assert.equal((await loadCharacter(file))?.character.birthstamp, original.character.birthstamp);
});

test("viewing a missing character gives a creation prompt without creating a save", async t => {
	const { directory } = await temporarySave(t);
	const request = command("character");
	await handleCommand(request.interaction, boundServices(directory));
	assert.match(request.messages.at(-1)?.content ?? "", /Use \/create/);
	assert.deepEqual(await readdir(directory), []);
});

test("DM requests and invalid creation input are rejected before storage", async t => {
	const { directory } = await temporarySave(t);
	const dm = command("create", {}, null);
	await handleCommand(dm.interaction, boundServices(directory));
	assert.equal(dm.messages.at(-1)?.flags, MessageFlags.Ephemeral);
	assert.match(dm.messages.at(-1)?.content ?? "", /inside a server/);
	const invalid = command("create", { name: " ", race: "Unknown", class: "Unknown" });
	await handleCommand(invalid.interaction, boundServices(directory));
	assert.equal(invalid.mock.deferred, false);
	assert.equal(invalid.messages.at(-1)?.flags, MessageFlags.Ephemeral);
	assert.deepEqual(await readdir(directory), []);
});

test("autocomplete filters canonical names without exposing stat metadata", async () => {
	let choices: { name: string; value: string }[] = [];
	let query = "SQUID";
	const interaction = {
		guildId: "111", commandName: "create",
		options: { getFocused: () => ({ name: "race", value: query }) },
		async respond(values: typeof choices) { choices = values; },
	} as unknown as AutocompleteInteraction;
	await handleAutocomplete(interaction);
	assert.deepEqual(choices, [{ name: "Land Squid", value: "Land Squid" }]);
	query = "";
	await handleAutocomplete(interaction);
	assert.ok(choices.length <= 25);
	assert.ok(choices.every(choice => !choice.value.includes("|")));
});

test("unexpected service errors give safe replies and leave internal details out of Discord", async t => {
	t.mock.method(console, "error", () => undefined);
	const request = command("character");
	const service: BotServices["characters"] = {
		async createPlayerCharacter() { throw new Error("Unexpected creation"); },
		async getPlayerCharacter() { throw new Error("private/internal/path.json"); },
	};
	await handleCommand(request.interaction, { characters: service });
	assert.match(request.messages.at(-1)?.content ?? "", /couldn't complete/);
	assert.doesNotMatch(request.messages.at(-1)?.content ?? "", /private|internal|path/);
});

test("character sheets fit Discord limits, preserve state, and distinguish capacity from time", () => {
	const character = makeSave().character;
	character.Traits.Name = "Long name ".repeat(300);
	for (const key of Object.keys(character.Equips) as (keyof typeof character.Equips)[]) character.Equips[key] = "Impressive ".repeat(200);
	character.Spells = Array.from({ length: 100 }, (_, i) => [`Spell ${i}`, "M".repeat(200)]);
	character.Inventory.push(...Array.from({ length: 100 }, (_, i): [string, number] => [`loot ${i} ` + "x".repeat(100), i + 1]));
	character.TaskBar = { position: 5581, max: 6000 };
	const before = structuredClone(character);
	const embed = buildCharacterEmbed(character);
	assert.deepEqual(character, before);
	assert.ok((embed.title?.length ?? 0) <= 256);
	assert.ok((embed.fields?.length ?? 0) <= 25);
	assert.ok(embed.fields?.every(field => field.value.length <= 1024));
	const strings = [embed.title ?? "", embed.description ?? "", embed.footer?.text ?? "", ...(embed.fields?.flatMap(field => [field.name, field.value]) ?? [])];
	assert.ok(strings.reduce((sum, value) => sum + value.length, 0) <= 6000);
	assert.match(embed.fields?.find(field => field.name === "Activity")?.value ?? "", /0\.4s remaining/);
	assert.ok(buildCharacterPages(makeSave().character).some(page => page.fields?.some(field => field.value.includes("cubits"))));
});

test("bootstrap help and missing configuration exit before any Discord connection", () => {
	const env = { ...process.env };
	delete env.DISCORD_TOKEN;
	const cwd = resolve(__dirname, "..");
	const help = spawnSync(process.execPath, ["--import", "tsx", "apps/bot/main.ts", "--bot", "--help"], {
		cwd, env, encoding: "utf8", timeout: 10_000,
	});
	assert.equal(help.status, 0, help.stderr);
	assert.match(help.stdout, /npm run bot/);
	const missing = spawnSync(process.execPath, ["--import", "tsx", "apps/bot/main.ts", "--bot"], {
		cwd, env, encoding: "utf8", timeout: 10_000,
	});
	assert.notEqual(missing.status, 0);
	assert.match(missing.stderr, /Set DISCORD_TOKEN/);
});

test("configuration supplies BotConfig.token and rejects an empty token", () => {
	assert.deepEqual(loadConfig({ DISCORD_TOKEN: " unit-token ", DISCORDQUEST_SAVE_DIR: "test-saves" }), {
		bot: { token: "unit-token" }, savesDirectory: resolve("test-saves"),
	});
	assert.throws(() => loadConfig({}), /Set DISCORD_TOKEN/);
	assert.throws(() => loadConfig({ DISCORD_TOKEN: "  " }), /Set DISCORD_TOKEN/);
});

function mockDiscord(t: TestContext) {
	const state = {
		clients: [] as Client[],
		destroyed: [] as Client[],
		registrations: [] as CommandDefinition[],
		initialGuilds: [] as { id: string; name: string }[],
		loginFailure: null as Error | null,
		register: async (definition: CommandDefinition): Promise<void> => { assert.ok(definition.name); },
	};
	t.mock.method(console, "log", () => undefined);
	const errors = t.mock.method(console, "error", () => undefined);
	t.mock.method(Client.prototype, "isReady", () => true);
	t.mock.method(Client.prototype, "login", async function (this: Client, token?: string) {
		state.clients.push(this);
		if (state.loginFailure) throw state.loginFailure;
		this.application = {
			commands: {
				async create(definition: CommandDefinition) {
					state.registrations.push(definition);
					await state.register(definition);
					return {};
				},
			},
		} as unknown as ClientApplication;
		for (const guild of state.initialGuilds) this.guilds.cache.set(guild.id, guild as Guild);
		queueMicrotask(() => { this.emit(Events.ClientReady, this as Client<true>); });
		return token ?? "unit-token";
	});
	t.mock.method(Client.prototype, "destroy", async function (this: Client) {
		state.destroyed.push(this);
	});
	return { state, errors };
}

test("Discord commands use the API and retain character and project state after bot restart", async t => {
	const dbClient = new PGlite();
	const database = drizzle(dbClient);
	await migrate(database, { migrationsFolder: resolve(__dirname, "../packages/database/migrations") });
	const token = "c".repeat(64);
	const api = await createApi(createPostgresGameRepository(database), token);
	t.after(async () => {
		await api.close();
		await dbClient.close();
	});
	await api.listen(0, "127.0.0.1");
	const origin = await api.getUrl();
	const guildId = "123456789012345678";
	const userId = "234567890123456789";
	const { state } = mockDiscord(t);
	state.initialGuilds.push({ id: guildId, name: "Test" });
	const start = () => startBot({ token: "mock-discord" }, createApiServices(token, origin));
	let bot = await start();
	t.after(() => stopBot(bot));
	async function run(name: string, options: Record<string, string> = {}) {
		const request = command(name, options, guildId, userId);
		await handleCommand(request.interaction, bot.services);
		return request.messages.at(-1)!;
	}
	const hero = { name: "Mira", race: "Land Squid", class: "Battle-Felon" };
	assert.match((await run("help")).embeds![0]!.title!, /Your character/);
	assert.match((await run("character")).content!, /create/);
	assert.match((await run("create", hero)).embeds![0]!.title!, /Mira/);
	assert.match((await run("create", hero)).content!, /already have/);
	const guild = await run("guild");
	assert.match(JSON.stringify(guild.embeds), /No active project/);
	assert.match(JSON.stringify((await run("upgrade", { name: "workshop" })).embeds), /Guild Workshop/);
	assert.match((await run("upgrade", { name: "tavern" })).content!, /different project/);
	const edits: Reply[] = [];
	await handleButton({
		customId: guild.components![0]!.toJSON().components[3]!.custom_id!,
		guildId, user: { id: userId }, message: { id: "test-message" },
		async deferUpdate() {},
		async editReply(payload: Reply) { edits.push(payload); },
	} as unknown as ButtonInteraction, bot.services);
	assert.match(JSON.stringify(edits[0]?.embeds), /Guild Workshop/);
	await stopBot(bot);
	bot = await start();
	assert.match((await run("character")).embeds![0]!.title!, /Mira/);
	assert.match(JSON.stringify((await run("leaderboard")).embeds), /1\. Mira/);
	assert.match(JSON.stringify((await run("guild")).embeds), /Guild Workshop/);
	const rejected = command("character", {}, guildId, userId);
	await handleCommand(rejected.interaction, createApiServices("d".repeat(64), origin));
	assert.match(rejected.messages.at(-1)!.content!, /try again shortly/);
});

test("gateway removals request membership verification and startup requests a scan", async t => {
	const { directory } = await temporarySave(t);
	mockDiscord(t);
	const calls: string[] = [];
	const bot = await startBot({ token: "mock-discord" }, {
		...boundServices(directory),
		async suspendGuild(id) { calls.push("suspend " + id); },
		membership: {
			async reconcile() { calls.push("scan"); },
			async verify(guildId, userId) { calls.push(guildId + "/" + userId); },
		},
	});
	bot.client.emit(Events.GuildMemberRemove, { guild: { id: "111" }, id: "222" } as PartialGuildMember);
	bot.client.emit(Events.GuildUnavailable, { id: "333" } as Guild);
	bot.client.emit(Events.GuildDelete, { id: "444" } as Guild);
	await stopBot(bot);
	assert.deepEqual(calls, ["scan", "111/222", "suspend 444"]);
});

test("a mismatched development application cannot register commands", async t => {
	const { directory } = await temporarySave(t);
	const { state } = mockDiscord(t);
	await assert.rejects(startBot({ token: "unit-token", applicationId: "123" }, boundServices(directory)), /DEV_DISCORD_CLIENT_ID/);
	assert.equal(state.registrations.length, 0);
	assert.equal(state.destroyed.length, 1);
});

test("startBot waits for registration and only registers once per client", async t => {
	const { directory } = await temporarySave(t);
	const { state } = mockDiscord(t);
	let release!: () => void;
	const registration = new Promise<void>(resolve => { release = resolve; });
	state.register = async () => { await registration; };
	let returned = false;
	const started = startBot({ token: "unit-token" }, boundServices(directory));
	void started.then(() => { returned = true; });
	await nextTurn();
	assert.equal(returned, false);
	assert.equal(state.registrations.length, 1);
	release();
	const handle = await started;
	assert.equal(state.registrations.length, 6);
	handle.client.emit(Events.ClientReady, handle.client as Client<true>);
	await nextTurn();
	assert.equal(state.registrations.length, 6);
	await stopBot(handle);
});

test("shutdown drains a real character save and rejects new interactions", async t => {
	const { directory } = await temporarySave(t);
	const { state } = mockDiscord(t);
	let release!: () => void;
	const saving = new Promise<void>(resolve => { release = resolve; });
	let calls = 0;
	const services = boundServices(directory);
	const create = services.characters.createPlayerCharacter;
	services.characters.createPlayerCharacter = async options => {
		calls += 1;
		await saving;
		return create(options);
	};
	const handle = await startBot({ token: "unit-token" }, services);
	const request = command("create", { name: "Darwin", race: "Land Squid", class: "Battle-Felon" });
	Object.assign(request.interaction, { client: handle.client });
	handle.client.emit(Events.InteractionCreate, request.interaction);
	await nextTurn();
	assert.equal(calls, 1);
	assert.equal(handle.pending.size, 1);
	const stopping = stopBot(handle);
	const repeatedStop = stopBot(handle);
	handle.client.emit(Events.InteractionCreate, request.interaction);
	await nextTurn();
	assert.equal(calls, 1);
	assert.equal(state.destroyed.length, 0);
	release();
	await Promise.all([stopping, repeatedStop]);
	assert.equal(state.destroyed.length, 1);
	assert.equal(handle.pending.size, 0);
	assert.equal((await loadCharacter(resolve(directory, "111", "222.json")))?.character.Traits.Name, "Darwin");
});

test("login and registration failures disconnect and do not log raw credentials", async t => {
	const { directory } = await temporarySave(t);
	const { state, errors } = mockDiscord(t);
	const failure = new Error("private-unit-token");
	state.loginFailure = failure;
	await assert.rejects(startBot({ token: "private-unit-token" }, boundServices(directory)), error => error === failure);
	assert.equal(state.destroyed.length, 1);
	state.loginFailure = null;
	state.register = async () => { throw failure; };
	await assert.rejects(startBot({ token: "private-unit-token" }, boundServices(directory)), error => error === failure);
	assert.equal(state.destroyed.length, 2);
	assert.doesNotMatch(JSON.stringify(errors.mock.calls.map(call => call.arguments)), /private-unit-token/);
});


test("real guild/create/upgrade commands share the persistent backend and return paginated sheets", async (t) => {
	const { directory } = await temporarySave(t);
	const progression = createProgressionService({ repository: createGameRepository(directory), now: () => 1000 });
	const services: BotServices = { characters: createCharacterService(progression), guilds: createGuildService(progression) };
	const create = command("create", { name: "Darwin", race: "Land Squid", class: "Battle-Felon" });
	await handleCommand(create.interaction, services);
	assert.ok(create.messages.at(-1)?.components?.length);
	const guild = command("guild");
	await handleCommand(guild.interaction, services);
	assert.match(guild.messages.at(-1)?.embeds?.[0]?.title ?? "", /Guild of Server 111/);
	const project = command("upgrade", { name: "workshop" });
	await handleCommand(project.interaction, services);
	assert.equal((await services.guilds!.getGuild("111")).guild.activeProject?.upgradeId, "workshop");
	const nextId = guild.messages.at(-1)!.components![0]!.toJSON().components[2]!.custom_id!;
	let updates = 0;
	const button = { customId: nextId, guildId: "111", user: { id: "222" }, message: { id: "test-message" },
		async deferUpdate() {}, async editReply(payload: Reply) { updates++; assert.match(payload.embeds?.[0]?.title ?? "", /Projects/); },
	} as unknown as ButtonInteraction;
	await handleButton(button, services);
	assert.equal(updates, 1);
});

test("leaderboard is public, works for spectators, and Refresh reloads saved contribution", async (t) => {
	const { directory } = await temporarySave(t);
	let now = 0;
	const progression = createProgressionService({ repository: createGameRepository(directory), now: () => now });
	const services: BotServices = { characters: createCharacterService(progression), guilds: createGuildService(progression) };
	for (const [userId, name] of [["222", "Alice"], ["333", "Mira"]]) {
		const create = command("create", { name: name!, race: "Land Squid", class: "Battle-Felon" }, "111", userId);
		await handleCommand(create.interaction, services);
		assert.equal(create.mock.deferFlags, MessageFlags.Ephemeral);
	}
	await progression.withCurrentGuild("111", (context) => {
		context.characters["222"]!.guildContributionTotal = 200;
		context.characters["333"]!.guildContributionTotal = 50;
		context.guild.totalContributionEarned = 250;
	});
	const request = command("leaderboard", {}, "111", "999");
	await handleCommand(request.interaction, services);
	assert.equal(request.mock.deferFlags, undefined);
	const reply = request.messages.at(-1)!;
	assert.match(reply.embeds?.[0]?.title ?? "", /Contribution leaderboard/);
	assert.match(reply.embeds?.[0]?.description ?? "", /Guild lifetime: 250 points/);
	const rows = reply.embeds![0]!.fields!.map((field) => field.value).join("");
	assert.ok(rows.indexOf("Alice") < rows.indexOf("Mira"));
	assert.equal((await services.guilds!.getGuild("111")).members.length, 2);
	now = 60_000;
	let updates = 0;
	const refreshId = reply.components![0]!.toJSON().components[3]!.custom_id!;
	await handleButton({ customId: refreshId, guildId: "111", user: { id: "999" }, message: { id: "test-message" },
		async deferUpdate() {}, async editReply() { updates++; },
	} as unknown as ButtonInteraction, services);
	assert.equal(updates, 1);
	assert.ok((await services.guilds!.getGuild("111")).guild.totalContributionEarned > 250);
	const guild = command("guild");
	await handleCommand(guild.interaction, services);
	assert.equal(guild.mock.deferFlags, undefined);
	assert.ok(guild.messages.at(-1)?.embeds?.[0]?.fields?.some((field) => field.name === "Guild lifetime contribution"));
	const help = command("help");
	await handleCommand(help.interaction, services);
	assert.equal(help.mock.deferFlags, MessageFlags.Ephemeral);
	const dm = command("leaderboard", {}, null);
	await handleCommand(dm.interaction, services);
	assert.equal(dm.mock.deferred, false);
	assert.equal(dm.messages.at(-1)?.flags, MessageFlags.Ephemeral);
});

test("ready backfills guilds, join initializes once per event, and shutdown drains join work", async (t) => {
	const { directory } = await temporarySave(t);
	const { state } = mockDiscord(t);
	state.initialGuilds.push({ id: "111", name: "Existing" });
	const calls: string[] = [];
	let release!: () => void;
	const waiting = new Promise<void>((resolve) => { release = resolve; });
	const services = boundServices(directory);
	services.guilds = {
		async ensureGuild(id, name) { calls.push(`${id}:${name}`); if (id === "333") await waiting; return createGuildState(id, 0, name); },
		async getGuild() { throw new Error("Unexpected read"); },
		async getLeaderboard() { throw new Error("Unexpected leaderboard"); },
		async startUpgrade() { throw new Error("Unexpected project"); },
	};
	const handle = await startBot({ token: "unit-token" }, services);
	assert.deepEqual(calls, ["111:Existing"]);
	handle.client.emit(Events.GuildCreate, { id: "333", name: "New" } as Guild);
	await nextTurn();
	const stopped = stopBot(handle);
	await nextTurn();
	assert.equal(state.destroyed.length, 0);
	handle.client.emit(Events.GuildCreate, { id: "444", name: "Ignored" } as Guild);
	release();
	await stopped;
	assert.deepEqual(calls, ["111:Existing", "333:New"]);
	assert.equal(state.destroyed.length, 1);
});

test("button interactions route through the bot and are drained before shutdown", async (t) => {
	const { directory } = await temporarySave(t);
	const { state } = mockDiscord(t);
	let release!: () => void;
	const waiting = new Promise<void>((resolve) => { release = resolve; });
	let calls = 0, cleared = false;
	const services = boundServices(directory);
	services.pages = { async open() {}, async handleButton() { calls++; await waiting; return true; }, clear() { cleared = true; } };
	const handle = await startBot({ token: "unit-token" }, services);
	handle.client.emit(Events.InteractionCreate, {
		isChatInputCommand: () => false, isAutocomplete: () => false, isButton: () => true,
	} as unknown as ButtonInteraction);
	await nextTurn();
	assert.equal(calls, 1);
	const stopped = stopBot(handle);
	await nextTurn();
	assert.equal(state.destroyed.length, 0);
	release();
	await stopped;
	assert.equal(cleared, true);
});
