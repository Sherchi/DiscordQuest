import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { advanceCharacter } from "../game/Progression";
import { InvalidSaveError, loadCharacter, saveCharacter } from "../game/SaveLoad";
import { makeSave, temporarySave } from "./helpers";

test("missing files return null", async t => {
  const { filePath } = await temporarySave(t);
  assert.equal(await loadCharacter(filePath), null);
});

test("a complete save round-trips without changing its data or cursor", async t => {
  const { filePath } = await temporarySave(t);
  const save = makeSave();
  advanceCharacter(save.character, 12_345);
  save.lastSimulatedAtMs += 12_345;
  const before = structuredClone(save);
  await saveCharacter(filePath, save);
  assert.deepEqual(save, before);
  assert.deepEqual(await loadCharacter(filePath), before);
});

test("saving midway through an activity preserves future results", async t => {
  const { filePath } = await temporarySave(t);
  const save = makeSave("resume");
  const uninterrupted = structuredClone(save.character);
  advanceCharacter(uninterrupted, 3_600_000, { maxEvents: 0 });
  advanceCharacter(save.character, 12_345, { maxEvents: 0 });
  save.lastSimulatedAtMs += 12_345;
  await saveCharacter(filePath, save);
  const resumed = await loadCharacter(filePath);
  assert.ok(resumed);
  advanceCharacter(resumed.character, 3_600_000 - 12_345, { maxEvents: 0 });
  assert.deepEqual(resumed.character, uninterrupted);
});

test("invalid JSON is reported and left untouched", async t => {
  const { filePath } = await temporarySave(t);
  const text = "{ broken save";
  await writeFile(filePath, text);
  await assert.rejects(loadCharacter(filePath), InvalidSaveError);
  assert.equal(await readFile(filePath, "utf8"), text);
});

test("unsupported versions are rejected rather than reset", async t => {
  const { filePath } = await temporarySave(t);
  await writeFile(filePath, JSON.stringify({ ...makeSave(), schemaVersion: 2 }));
  await assert.rejects(loadCharacter(filePath), /schemaVersion/);
});

test("invalid random state is rejected on load", async t => {
  const { filePath } = await temporarySave(t);
  const save = makeSave();
  save.character.seed[0] = 2;
  await writeFile(filePath, JSON.stringify(save));
  await assert.rejects(loadCharacter(filePath), /seed/);
});

test("invalid state cannot overwrite an existing good save", async t => {
  const { filePath } = await temporarySave(t);
  const save = makeSave();
  await saveCharacter(filePath, save);
  const before = await readFile(filePath, "utf8");
  save.character.TaskBar.position = save.character.TaskBar.max + 1;
  await assert.rejects(saveCharacter(filePath, save), InvalidSaveError);
  assert.equal(await readFile(filePath, "utf8"), before);
});

test("repeated writes replace the snapshot and leave no temporary files", async t => {
  const { directory, filePath } = await temporarySave(t);
  const save = makeSave();
  await saveCharacter(filePath, save);
  advanceCharacter(save.character, 30_000);
  save.lastSimulatedAtMs += 30_000;
  await saveCharacter(filePath, save);
  assert.deepEqual(await loadCharacter(filePath), save);
  assert.deepEqual(await readdir(directory), ["character.json"]);
});

test("failed replacement cleans up its temporary file", async t => {
  const { directory } = await temporarySave(t);
  const destination = join(directory, "existing-directory");
  await mkdir(destination);
  await assert.rejects(saveCharacter(destination, makeSave()));
  assert.deepEqual(await readdir(directory), ["existing-directory"]);
});
