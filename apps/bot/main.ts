import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { startBot, stopBot, type BotHandle, type BotServices } from "./src/Bot";
import { loadConfig } from "./config";
import { botApiToken, ConfigurationError, developmentBot, developmentEnv } from "@discordquest/config";
import { createApiServices } from "./src/GameApi";
import { buildCommandDefinitions } from "./src/Commands";
import { createGameRepository } from "@discordquest/game/storage/GameRepository";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import { createGuildService } from "@discordquest/game/GuildService";
import {
	createPlayerCharacter,
	createCharacterService,
	getPlayerCharacter,
	type CreatePlayerCharacterOptions,
	type PlayerKey,
} from "@discordquest/game/CharacterService";
import type { CharacterSave, CharacterState } from "@discordquest/game/CharacterState";
import { advanceCharacter } from "@discordquest/game/Progression";
import { loadCharacter } from "@discordquest/game/SaveLoad";

interface AppHandles {
	bot: BotHandle;
	stopping: boolean;
	stopPromise: Promise<void> | null;
}

// These dedicated test IDs keep this check separate from your usual character.
const PLAYERS = [
	{
		guildId: "test-server",
		userId: "player-1",
		name: "Darwin",
		race: "Land Squid",
		class: "Battle-Felon",
	},
	{
		guildId: "test-server",
		userId: "player-2",
		name: "Mira",
		race: "Elf",
		class: "Mage Illusioner",
	},
] as const satisfies readonly CreatePlayerCharacterOptions[];

// 1. Export: main
export async function main(): Promise<void> {
	const { values } = parseArgs({
		options: {
			bot: { type: "boolean", default: false },
			api: { type: "boolean", default: false },
			dev: { type: "boolean", default: false },
			preview: { type: "boolean", default: false },
			"save-dir": { type: "string" },
			help: { type: "boolean", default: false },
		},
		strict: true,
		allowPositionals: false,
	});
	if (values.help) {
		console.log("Usage: npm start -- [--save-dir path]");
		console.log("Default: saves/two-player-check. Runs the checks once, then exits.");
		console.log("npm run bot — connect to Discord and register /create, /character, /guild, /leaderboard, /upgrade, and /help.");
		console.log("Bot configuration: DISCORD_TOKEN; optional DISCORDQUEST_SAVE_DIR.");
		console.log("npm run bot:api — use the local NestJS API with DISCORD_TOKEN and BOT_API_TOKEN.");
		return;
	}

	if (values.preview) {
		console.log("Offline bot preview:", buildCommandDefinitions().map(command => "/" + command.name).join(" "));
		return;
	}
	if (!values.bot) {
		await runTwoPlayerCheck(resolve(values["save-dir"] ?? "saves/two-player-check"));
		return;
	}

	if (values.dev || values.api) {
		if (values["save-dir"]) throw new ConfigurationError("API mode does not use --save-dir.");
		const env = values.dev ? developmentEnv() : process.env;
		const config = values.dev ? developmentBot(env) : loadConfig(env).bot;
		const token = botApiToken(env, values.dev ? "development" : "production");
		const bot = await startBot(config, createApiServices(token));
		installShutdownHooks({ bot, stopping: false, stopPromise: null });
		console.log("Using the local game API. Press Ctrl+C to stop.");
		return;
	}

	// Keep the existing live command on its file repository until the explicit cutover.
	const config = loadConfig(process.env);
	const directory = values["save-dir"] ? resolve(values["save-dir"]) : config.savesDirectory;
	const repository = createGameRepository(directory);
	const progression = createProgressionService({ repository });
	const services: BotServices = {
		characters: createCharacterService(progression),
		guilds: createGuildService(progression),
	};
	const bot = await startBot(config.bot, services);
	installShutdownHooks({ bot, stopping: false, stopPromise: null });
	console.log(`Character saves: ${directory}. Press Ctrl+C to stop.`);
}

// 2. Private helper: installShutdownHooks
function installShutdownHooks(handles: AppHandles): void {
	const shutdown = () => {
		void stopApplication(handles).catch(() => {
			console.error("Bot shutdown failed.");
			process.exitCode = 1;
		});
	};
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
}

// 3. Private helper: stopApplication
async function stopApplication(handles: AppHandles): Promise<void> {
	if (handles.stopPromise === null) {
		handles.stopping = true;
		handles.stopPromise = stopBot(handles.bot);
	}
	await handles.stopPromise;
}

// Existing console verification stays available alongside the UML bootstrap.
async function runTwoPlayerCheck(directory: string): Promise<void> {
	console.log(`Two-player check. Saves: ${directory}`);

	// 1. Create missing players; keep existing saves for the next restart check.
	for (const player of PLAYERS) {
		const previous = await loadCharacter(savePath(player, directory));
		if (previous) {
			console.log(`[LOADED] ${player.name}; last simulated ${new Date(previous.lastSimulatedAtMs).toISOString()}`);
		} else {
			await createPlayerCharacter(player, directory);
			console.log(`[CREATED] ${player.name} (${player.userId})`);
		}

		const saved = await requiredSave(player, directory);
		assert.equal(saved.character.Traits.Name, player.name);
		assert.equal(saved.character.Traits.Race, player.race);
		assert.equal(saved.character.Traits.Class, player.class);

		// 2. A rejected duplicate must leave the entire saved file untouched.
		const originalText = await readFile(savePath(player, directory), "utf8");
		await assert.rejects(
			createPlayerCharacter({ ...player, name: "Replacement" }, directory),
			/already have a character/,
		);
		assert.equal(await readFile(savePath(player, directory), "utf8"), originalText);
		console.log(`[PASS] Duplicate creation preserved ${player.name}'s save.`);
	}

	// 3. Reading/updating one player must not modify the other player's file.
	const [first, second] = PLAYERS;
	const secondBefore = await readFile(savePath(second, directory), "utf8");
	await checkedRetrieve(first, directory);
	assert.equal(await readFile(savePath(second, directory), "utf8"), secondBefore);
	console.log(`[PASS] Updating ${first.name} did not change ${second.name}'s save.`);

	const firstBefore = await readFile(savePath(first, directory), "utf8");
	await checkedRetrieve(second, directory);
	assert.equal(await readFile(savePath(first, directory), "utf8"), firstBefore);
	console.log(`[PASS] Updating ${second.name} did not change ${first.name}'s save.`);

	// 4-6. Each run resumes saved identities. Repeated reads may legitimately gain
	// a few milliseconds; checkedRetrieve proves that ONLY that new time is used.
	const rows = [];
	for (const player of PLAYERS) {
		const save = await checkedRetrieve(player, directory);
		console.log(`[PASS] Repeated retrieval did not double-credit ${player.name}.`);
		rows.push({
			Player: player.userId,
			Name: save.character.Traits.Name,
			Level: save.character.Traits.Level,
			XP: `${save.character.ExpBar.position}/${save.character.ExpBar.max}`,
			"Completed activities": save.character.tasks,
			Activity: save.character.kill,
		});
	}
	console.table(rows);
	console.log("All checks passed. The program now exits with both saves retained.");
	console.log("Wait a minute, then run npm start again to check progress while stopped.");
}

function savePath(player: PlayerKey, directory: string): string {
	return resolve(directory, player.guildId, `${player.userId}.json`);
}

// Read the file without advancing it, so we have a true before/after snapshot.
async function requiredSave(player: PlayerKey, directory: string): Promise<CharacterSave> {
	const save = await loadCharacter(savePath(player, directory));
	assert.ok(save, `Missing save for ${player.userId}`);
	return save;
}

async function checkedRetrieve(player: PlayerKey, directory: string): Promise<CharacterSave> {
	const before = await requiredSave(player, directory);
	const character = await getPlayerCharacter(player, directory);
	assert.ok(character, `Retrieving ${player.userId} returned no character`);
	const after = await requiredSave(player, directory);
	const elapsedMs = after.lastSimulatedAtMs - before.lastSimulatedAtMs;
	assert.ok(elapsedMs >= 0, "The saved simulation timestamp moved backwards");
	assert.deepEqual(identity(character), identity(before.character), "Character identity changed");

	// Simulate a CLONE as the expected result. This never changes the saved game.
	// Comparing the full state also checks XP, loot, equipment, tasks, and RNG.
	const expected = structuredClone(before.character);
	advanceCharacter(expected, elapsedMs, { maxEvents: 0 });
	if (elapsedMs > 0) {
		expected.stamp = after.lastSimulatedAtMs;
		expected.date = new Date(after.lastSimulatedAtMs).toString();
	}
	assert.deepEqual(character, expected, "Retrieval did not apply exactly the new elapsed time");
	assert.deepEqual(after.character, character, "Returned and persisted characters differ");

	console.log(`[PASS] ${character.Traits.Name}: identity preserved; processed ${(elapsedMs / 1000).toFixed(3)} seconds since its saved timestamp.`);
	return after;
}

function identity(character: CharacterState) {
	return {
		name: character.Traits.Name,
		race: character.Traits.Race,
		class: character.Traits.Class,
		birthstamp: character.birthstamp,
		birthday: character.birthday,
		dna: character.dna,
	};
}

main().catch((error: unknown) => {
	if (error instanceof ConfigurationError) {
		console.error("[FAIL]", error.message);
	} else if (process.argv.includes("--bot")) {
		// Configuration errors use a fixed message; never dump bot credentials or
		// raw SDK request details into the startup log.
		const message = !process.argv.includes("--dev") && !process.env.DISCORD_TOKEN?.trim()
			? "Set DISCORD_TOKEN in your local .env file first."
			: "Bot startup failed. See the operational error above.";
		console.error("[FAIL]", message);
	} else {
		console.error("[FAIL]", error instanceof Error ? error.message : String(error));
	}
	process.exitCode = 1;
});
