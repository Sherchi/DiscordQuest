import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { CharacterSave, CharacterState } from "./CharacterState";
import { createCharacter } from "./CreateCharacter";
import { listClasses,listRaces } from "./GameData";
import { advanceCharacter } from "./Progression";
import { loadCharacter, saveCharacter } from "./SaveLoad";
import {GameError} from "./Error";
import type { ProgressionServiceApi } from "./ProgressionService";
import { assertId } from "../storage/GameRepository";

export interface PlayerKey {
	guildId: string;
	userId: string;
}

export interface CreatePlayerCharacterOptions extends PlayerKey {
	name: string;
	race: string;
	class: string;
}

// The character operations passed to the bot and its command handlers.
// `typeof` keeps this contract aligned with the functions below.
export interface CharacterServiceApi {
	createPlayerCharacter: typeof createPlayerCharacter;
	getPlayerCharacter: typeof getPlayerCharacter;
}

// Shared bot implementation. Standalone exports below remain console-prototype APIs.
export function createCharacterService(progression: ProgressionServiceApi): CharacterServiceApi {
	return {
		async createPlayerCharacter(options) {
			assertId(options.guildId);
			assertId(options.userId);
			const name = options.name.trim();
			if (!name || name.length > 80 || !listRaces().includes(options.race) || !listClasses().includes(options.class)) {
				throw new GameError("INVALID_OPTION", "Choose a valid name, race, and class.");
			}
			return progression.withCurrentGuild(options.guildId, (context) => {
				if (Object.hasOwn(context.characters, options.userId)) throw new GameError("CHARACTER_EXISTS", "You already have a character in this server.");
				const character = createCharacter({ ...options, name, seed: progression.newSeed() });
				character.birthstamp = context.nowMs;
				character.stamp = context.nowMs;
				character.birthday = new Date(context.nowMs).toString();
				character.date = character.birthday;
				context.characters[options.userId] = {
					schemaVersion: 1, guildId: options.guildId, userId: options.userId,
					lastSimulatedAtMs: context.nowMs, guildContributionTotal: 0, character,
				};
				return character;
			});
		},
		async getPlayerCharacter(player) {
			assertId(player.guildId);
			assertId(player.userId);
			return progression.withCurrentGuild(player.guildId, (context) => context.characters[player.userId]?.character ?? null);
		},
	};
}

// Operations for the same character run in order within this Node process.
const pendingOperations = new Map<string, Promise<unknown>>();

/** Create one character per server/user pair. Existing saves are never replaced. */
export async function createPlayerCharacter(
	options: CreatePlayerCharacterOptions,
	savesDirectory = "saves",
): Promise<CharacterState> {
	const filePath = characterPath(options, savesDirectory);
	const name = options.name.trim();

	if (!name) throw new GameError("INVALID_OPTION", "Character name cannot be empty.");

	// GameData entries include metadata, e.g. "Land Squid|STR,HP Max".
	if (!listRaces().includes(options.race)) {
		throw new GameError("INVALID_OPTION", `Unknown race: ${options.race}`);
	}

	if (!listClasses().includes(options.class)) {
		throw new GameError("INVALID_OPTION", `Unknown class: ${options.class}`);
	}

	return withCharacterLock(filePath, async () => {
		if (await loadCharacter(filePath)) {
			throw new GameError("CHARACTER_EXISTS", "You already have a character in this server.");
		}

		const character = createCharacter({
			name,
			race: options.race,
			class: options.class,
			seed: randomUUID(),
		});

		const save: CharacterSave = {
			schemaVersion: 1,
			lastSimulatedAtMs: character.birthstamp,
			character,
		};

		await saveCharacter(filePath, save);
		return character;
	});
}

/** Load a character, process all elapsed time, and persist the updated snapshot. */
export async function getPlayerCharacter(
	player: PlayerKey,
	savesDirectory = "saves",
): Promise<CharacterState | null> {
	const filePath = characterPath(player, savesDirectory);

	return withCharacterLock(filePath, async () => {
		const save = await loadCharacter(filePath);
		if (!save) return null;

		// A backwards system-clock adjustment must not rewind the simulation cursor.
		const now = Math.max(Date.now(), save.lastSimulatedAtMs);
		const elapsedMs = now - save.lastSimulatedAtMs;

		if (elapsedMs > 0) {
			advanceCharacter(save.character, elapsedMs, { maxEvents: 0 });

			save.lastSimulatedAtMs = now;
			save.character.stamp = now;
			save.character.date = new Date(now).toString();

			await saveCharacter(filePath, save);
		}

		return save.character;
	});
}

function characterPath(player: PlayerKey, savesDirectory: string): string {
	// Accept Discord IDs and simple console-test IDs; reject path separators.
	for (const [label, value] of [
		["guildId", player.guildId],
		["userId", player.userId],
	] as const) {
		if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
			throw new GameError("INVALID_OPTION", `${label} must contain only letters, numbers, _ or -.`);
		}
	}

	return resolve(savesDirectory, player.guildId, `${player.userId}.json`);
}

/** This queue protects one process; multiple bot processes need shared locking. */
async function withCharacterLock<T>(
	filePath: string,
	operation: () => Promise<T>,
): Promise<T> {
	const previous = pendingOperations.get(filePath) ?? Promise.resolve();
	const next = previous.catch(() => undefined).then(operation);

	pendingOperations.set(filePath, next);

	try {
		return await next;
	} finally {
		if (pendingOperations.get(filePath) === next) {
			pendingOperations.delete(filePath);
		}
	}
}
