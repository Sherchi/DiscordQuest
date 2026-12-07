import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import type { CharacterSave } from "../game/CharacterState";
import { advanceCharacter } from "../game/Progression";
import { loadCharacter, saveCharacter } from "../game/SaveLoad";
import { makeSave, temporarySave } from "./helpers";

function runCheck(directory: string) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "main.ts", "--save-dir", directory], {
    cwd: resolve(__dirname, ".."), encoding: "utf8", timeout: 20_000,
  });
  if (result.error) throw result.error;
  return result;
}

function playerPath(directory: string, player: number): string {
  return resolve(directory, "test-server", `player-${player}.json`);
}

async function readSave(directory: string, player: number): Promise<CharacterSave> {
  const save = await loadCharacter(playerPath(directory, player));
  assert.ok(save);
  return save;
}

function fixture(player: number, now: number): CharacterSave {
  const save = makeSave(`player-${player}`, now);
  save.character.Traits.Name = player === 1 ? "Darwin" : "Mira";
  if (player === 2) {
    save.character.Traits.Race = "Elf";
    save.character.Traits.Class = "Mage Illusioner";
  }
  return save;
}

function assertExactlyElapsed(before: CharacterSave, after: CharacterSave): void {
  const elapsed = after.lastSimulatedAtMs - before.lastSimulatedAtMs;
  assert.ok(elapsed >= 0);
  const expected = structuredClone(before.character);
  advanceCharacter(expected, elapsed, { maxEvents: 0 });
  if (elapsed > 0) {
    expected.stamp = after.lastSimulatedAtMs;
    expected.date = new Date(after.lastSimulatedAtMs).toString();
  }
  assert.deepEqual(after.character, expected);
}

test("the check creates two independent characters and rejects replacement attempts", async t => {
  const { directory } = await temporarySave(t);
  const result = runCheck(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[CREATED\] Darwin/);
  assert.match(result.stdout, /\[CREATED\] Mira/);
  assert.match(result.stdout, /Duplicate creation preserved Darwin/);
  assert.match(result.stdout, /Duplicate creation preserved Mira/);
  assert.match(result.stdout, /Updating Darwin did not change Mira/);
  assert.match(result.stdout, /Updating Mira did not change Darwin/);
  const first = await readSave(directory, 1);
  const second = await readSave(directory, 2);
  assert.equal(first.character.Traits.Name, "Darwin");
  assert.equal(second.character.Traits.Name, "Mira");
  assert.notDeepEqual(first.character.dna, second.character.dna);
  assert.equal(first.character.Traits.Level, 1);
  assert.equal(second.character.Traits.Level, 1);
});

test("a new process resumes both saved identities after a real pause", async t => {
  const { directory } = await temporarySave(t);
  assert.equal(runCheck(directory).status, 0);
  const first = await readSave(directory, 1);
  const second = await readSave(directory, 2);
  await delay(50);
  const restarted = runCheck(directory);
  assert.equal(restarted.status, 0, restarted.stderr);
  assert.match(restarted.stdout, /\[LOADED\] Darwin/);
  assert.match(restarted.stdout, /\[LOADED\] Mira/);
  const firstAfter = await readSave(directory, 1);
  const secondAfter = await readSave(directory, 2);
  assert.ok(firstAfter.lastSimulatedAtMs > first.lastSimulatedAtMs);
  assert.ok(secondAfter.lastSimulatedAtMs > second.lastSimulatedAtMs);
  assertExactlyElapsed(first, firstAfter);
  assertExactlyElapsed(second, secondAfter);
});

test("different offline intervals and repeated retrievals apply exactly once", async t => {
  const { directory } = await temporarySave(t);
  const first = fixture(1, Date.now() - 3_600_000);
  const second = fixture(2, Date.now() - 120_000);
  await saveCharacter(playerPath(directory, 1), first);
  await saveCharacter(playerPath(directory, 2), second);
  const result = runCheck(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Repeated retrieval did not double-credit Darwin/);
  assert.match(result.stdout, /Repeated retrieval did not double-credit Mira/);
  assertExactlyElapsed(first, await readSave(directory, 1));
  assertExactlyElapsed(second, await readSave(directory, 2));
});

test("future saved timestamps remain unchanged through all repeated reads", async t => {
  const { directory } = await temporarySave(t);
  const first = fixture(1, Date.now() + 60_000);
  const second = fixture(2, Date.now() + 60_000);
  await saveCharacter(playerPath(directory, 1), first);
  await saveCharacter(playerPath(directory, 2), second);
  const result = runCheck(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readSave(directory, 1), first);
  assert.deepEqual(await readSave(directory, 2), second);
});

test("a corrupt save fails the check without replacing its bytes", async t => {
  const { directory } = await temporarySave(t);
  await saveCharacter(playerPath(directory, 1), fixture(1, Date.now()));
  await writeFile(playerPath(directory, 1), "{broken", "utf8");
  const result = runCheck(directory);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /\[FAIL\].*Cannot parse save file/);
  assert.equal(await readFile(playerPath(directory, 1), "utf8"), "{broken");
});

test("an existing character with another identity is reported without replacement", async t => {
  const { directory } = await temporarySave(t);
  await saveCharacter(playerPath(directory, 1), makeSave("different-owner"));
  const before = await readFile(playerPath(directory, 1), "utf8");
  const result = runCheck(directory);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /\[FAIL\]/);
  assert.equal(await readFile(playerPath(directory, 1), "utf8"), before);
});
