import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import type { CharacterRecord } from "../game/CharacterState";
import type { GuildState } from "../game/GuildState";
import { assertCharacterSave, loadCharacter } from "../game/SaveLoad";
import { GameError, InvalidSaveError } from "../game/Error";

export interface GuildRecords {
	schemaVersion: 2;
	guild: GuildState;
	characters: Record<string, CharacterRecord>;
}

type LegacyGuildRecords = Omit<GuildRecords, "schemaVersion" | "guild"> & {
	schemaVersion: 1;
	guild: Omit<GuildState, "schemaVersion" | "totalContributionEarned"> & { schemaVersion: 1 };
};

type StoredGuildRecords = GuildRecords | LegacyGuildRecords;

export interface GuildTransaction {
	loadSnapshot(): Promise<GuildRecords | null>;
	loadCharacterFiles(): Promise<Record<string, CharacterRecord>>;
	saveSnapshot(records: GuildRecords): Promise<void>;
}

export interface GameRepository {
	withGuildTransaction<T>(guildId: string, action: (tx: GuildTransaction) => Promise<T>): Promise<T>;
}

// One process owns a save directory. The shared queue also covers separate factories.
const pending = new Map<string, Promise<unknown>>();

export function createGameRepository(directory: string): GameRepository {
	return {
		async withGuildTransaction(guildId, action) {
			assertId(guildId);
			const path = resolve(directory, ".guilds", `${guildId}.json`);
			const previous = pending.get(path) ?? Promise.resolve();
			const task = previous.catch(() => undefined).then(async () => {
				let staged: GuildRecords | null = null;
				const result = await action({
					async loadSnapshot() {
						const loaded = await loadSnapshot(path, guildId);
						if (!loaded) return null;
						// Commit a successful migration under the same lock and atomic save path.
						if (loaded.migrated) staged = structuredClone(loaded.records);
						return loaded.records;
					},
					loadCharacterFiles: () => loadCharacterFiles(directory, guildId),
					async saveSnapshot(records) {
						assertCurrentGuildRecords(records, guildId);
						staged = structuredClone(records);
					},
				});
				if (staged) await writeSnapshot(path, staged);
				return result;
			});
			pending.set(path, task);
			try {
				return await task;
			} finally {
				if (pending.get(path) === task) pending.delete(path);
			}
		},
	};
}

export function assertId(value: string): void {
	if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)
		|| Object.hasOwn(Object.prototype, value) || value === "prototype") {
		throw new GameError("INVALID_OPTION", "Invalid server or player ID.");
	}
}


async function loadSnapshot(path: string, guildId: string): Promise<{ records: GuildRecords; migrated: boolean } | null> {
	let text: string;
	try { text = await readFile(path, "utf8"); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
	let value: unknown;
	try { value = JSON.parse(text); }
	catch (cause) { throw new InvalidSaveError("Cannot parse guild snapshot.", { cause }); }
	assertGuildRecords(value, guildId);
	if (value.schemaVersion === 2) return { records: value, migrated: false };
	const totalContributionEarned = Object.values(value.characters).reduce((total, member) => total + member.guildContributionTotal, 0);
	const records: GuildRecords = { ...value, schemaVersion: 2,
		guild: { ...value.guild, schemaVersion: 2, totalContributionEarned } };
	assertGuildRecords(records, guildId);
	return { records, migrated: true };
}

async function loadCharacterFiles(directory: string, guildId: string) {
	const folder = resolve(directory, guildId);
	let names: string[];
	try { names = await readdir(folder); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
	const characters: Record<string, CharacterRecord> = Object.create(null);
	for (const name of names.sort()) {
		if (!name.endsWith(".json")) continue;
		const userId = name.slice(0, -5);
		assertId(userId);
		const save = await loadCharacter(resolve(folder, name));
		if (save) characters[userId] = { ...save, guildId, userId, guildContributionTotal: 0 };
	}
	return characters;
}

async function writeSnapshot(path: string, records: GuildRecords): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${randomUUID()}.tmp`;
	try {
		await writeFile(temporary, JSON.stringify(records) + "\n", { flag: "wx" });
		await rename(temporary, path);
	} catch (error) {
		await unlink(temporary).catch(() => undefined);
		throw error;
	}
}


export function assertCurrentGuildRecords(value: unknown, guildId: string): asserts value is GuildRecords {
	assertGuildRecords(value, guildId);
	if (value.schemaVersion !== 2) throw new InvalidSaveError("Only version 2 guild snapshots can be saved.");
}

function assertGuildRecords(value: unknown, guildId: string): asserts value is StoredGuildRecords {
	const fail = (): never => { throw new InvalidSaveError("Invalid guild snapshot; the saved file was left untouched."); };
	const record = (v: unknown): Record<string, unknown> => {
		if (!v || typeof v !== "object" || Array.isArray(v)) return fail();
		return v as Record<string, unknown>;
	};
	const number = (v: unknown, minimum = 0): number => {
		if (typeof v !== "number" || !Number.isFinite(v) || v < minimum) return fail();
		return v;
	};
	const integer = (v: unknown, minimum = 0): number => {
		const n = number(v, minimum);
		if (!Number.isSafeInteger(n)) return fail();
		return n;
	};
	const string = (v: unknown): string => { if (typeof v !== "string") return fail(); return v; };
	const snapshot = record(value);
	if (snapshot.schemaVersion !== 1 && snapshot.schemaVersion !== 2) fail();
	const guild = record(snapshot.guild);
	if (guild.schemaVersion !== snapshot.schemaVersion || guild.guildId !== guildId) fail();
	string(guild.guildName);
	integer(guild.guildLevel, 1);
	integer(guild.completedQuestCount);
	if (snapshot.schemaVersion === 2) number(guild.totalContributionEarned);
	const cursor = integer(guild.lastSimulatedAtMs);
	number(guild.questCarry);
	number(guild.upgradeCarry);
	const bar = (v: unknown, project: boolean) => {
		if (v === null) return;
		const state = record(v);
		const target = number(state.target, Number.MIN_VALUE);
		if (number(state.progress) > target || integer(state.startedAtMs) > cursor) fail();
		if (project) { string(state.upgradeId); integer(state.targetLevel, 1); }
		else { string(state.instanceId); string(state.definitionId); string(state.name); }
	};
	bar(guild.activeQuest, false);
	bar(guild.activeProject, true);
	if (!Array.isArray(guild.upgrades)) fail();
	const upgrades = new Set<string>();
	for (const entry of guild.upgrades as unknown[]) {
		const upgrade = record(entry);
		const id = string(upgrade.upgradeId);
		if (upgrades.has(id)) fail();
		upgrades.add(id);
		integer(upgrade.level);
	}
	const characters = record(snapshot.characters);
	if (integer(guild.guildMemberCount) !== Object.keys(characters).length) fail();
	for (const [userId, raw] of Object.entries(characters)) {
		assertId(userId);
		const member = record(raw);
		if (member.userId !== userId || member.guildId !== guildId) fail();
		assertCharacterSave(member);
		if (member.lastSimulatedAtMs !== cursor || member.character.birthstamp > cursor) fail();
		number(member.guildContributionTotal);
	}
}
