import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { CharacterSave } from "@discordquest/game/CharacterState";
import { createCharacter } from "@discordquest/game/CreateCharacter";

export function makeSave(seed = "test-character", now = Date.now()): CharacterSave {
	const character = createCharacter({ name: "Saved Hero", race: "Land Squid", class: "Battle-Felon", seed });
	character.birthday = new Date(now).toString();
	character.birthstamp = now;
	character.date = character.birthday;
	character.stamp = now;
	return { schemaVersion: 1, lastSimulatedAtMs: now, character };
}

export async function temporarySave(t: TestContext): Promise<{ directory: string; filePath: string }> {
	const directory = await mkdtemp(join(tmpdir(), "discordquest-test-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	return { directory, filePath: join(directory, "character.json") };
}
