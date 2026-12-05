import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { advanceCharacter } from "../game/Progression";
import { loadCharacter, saveCharacter } from "../game/SaveLoad";
import { makeSave, temporarySave } from "./helpers";

function runOnce(filePath: string) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "main.ts", "--save", filePath, "--once"], {
    cwd: resolve(__dirname, ".."),
    encoding: "utf8",
    timeout: 20_000,
  });
  if (result.error) throw result.error;
  return result;
}

test("the runner creates a missing save without granting a free hour", async t => {
  const { filePath } = await temporarySave(t);
  const result = runOnce(filePath);
  assert.equal(result.status, 0, result.stderr);
  const save = await loadCharacter(filePath);
  assert.ok(save);
  assert.equal(save.character.Traits.Level, 1);
  assert.match(result.stdout, /Created Darwin/);
});

test("restart applies exactly the elapsed time to the existing character", async t => {
  const { filePath } = await temporarySave(t);
  const initial = makeSave("runner-resume", Date.now() - 3_600_000);
  await saveCharacter(filePath, initial);
  const first = runOnce(filePath);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Loaded Saved Hero/);
  const after = await loadCharacter(filePath);
  assert.ok(after);
  const expected = structuredClone(initial.character);
  advanceCharacter(expected, after.lastSimulatedAtMs - initial.lastSimulatedAtMs);
  expected.stamp = after.lastSimulatedAtMs;
  expected.date = new Date(after.lastSimulatedAtMs).toString();
  assert.deepEqual(after.character, expected);

  const second = runOnce(filePath);
  assert.equal(second.status, 0, second.stderr);
  const resumed = await loadCharacter(filePath);
  assert.ok(resumed);
  advanceCharacter(after.character, resumed.lastSimulatedAtMs - after.lastSimulatedAtMs);
  after.character.stamp = resumed.lastSimulatedAtMs;
  after.character.date = new Date(resumed.lastSimulatedAtMs).toString();
  assert.deepEqual(resumed.character, after.character);
});

test("a backwards clock cannot rewind a saved simulation cursor", async t => {
  const { filePath } = await temporarySave(t);
  const initial = makeSave("future-cursor", Date.now() + 60_000);
  await saveCharacter(filePath, initial);
  const result = runOnce(filePath);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await loadCharacter(filePath), initial);
});

test("the runner reports corrupt saves without replacing them", async t => {
  const { filePath } = await temporarySave(t);
  const text = "this is not a save";
  await writeFile(filePath, text);
  const result = runOnce(filePath);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Cannot parse save file/);
  assert.equal(await readFile(filePath, "utf8"), text);
});
