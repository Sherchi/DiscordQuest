import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceCharacter } from "../game/Progression";
import { makeSave } from "./helpers";

test("one large update matches many smaller updates", () => {
  const whole = makeSave().character;
  const split = structuredClone(whole);
  advanceCharacter(whole, 3_600_000, { maxEvents: 0 });
  let remaining = 3_600_000;
  while (remaining > 0) {
    const step = Math.min(13_337, remaining);
    advanceCharacter(split, step, { maxEvents: 0 });
    remaining -= step;
  }
  assert.deepEqual(split, whole);
  assert.ok(whole.Traits.Level > 1);
  assert.ok(whole.Spells.length > 0);
});

test("a day of catch-up matches hourly updates", () => {
  const whole = makeSave("one-day").character;
  const hourly = structuredClone(whole);
  advanceCharacter(whole, 86_400_000, { maxEvents: 0 });
  for (let hour = 0; hour < 24; hour++) advanceCharacter(hourly, 3_600_000, { maxEvents: 0 });
  assert.deepEqual(hourly, whole);
});

test("exact activity boundaries start the next prologue task", () => {
  const character = makeSave().character;
  advanceCharacter(character, 1999);
  assert.equal(character.tasks, 0);
  assert.equal(character.TaskBar.position, 1999);
  advanceCharacter(character, 1);
  assert.equal(character.tasks, 1);
  assert.equal(character.TaskBar.position, 0);
  assert.equal(character.TaskBar.max, 10_000);
  assert.equal(character.queue.length, 4);
});

test("interleaving characters preserves their independent random streams", () => {
  const a = makeSave("a").character;
  const b = makeSave("b").character;
  const expectedA = structuredClone(a);
  const expectedB = structuredClone(b);
  advanceCharacter(expectedA, 3_600_000, { maxEvents: 0 });
  advanceCharacter(expectedB, 3_600_000, { maxEvents: 0 });
  for (let minute = 0; minute < 60; minute++) {
    advanceCharacter(a, 60_000, { maxEvents: 0 });
    advanceCharacter(b, 60_000, { maxEvents: 0 });
  }
  assert.deepEqual(a, expectedA);
  assert.deepEqual(b, expectedB);
});

test("task display time converts milliseconds to seconds", () => {
  const character = makeSave().character;
  character.TaskBar.max = 6001;
  advanceCharacter(character, 1);
  assert.equal(character.TaskBar.remaining, 6000);
  assert.equal(character.TaskBar.time, "6 seconds");
});

test("zero elapsed time is a no-op and invalid time is rejected", () => {
  const character = makeSave().character;
  const before = structuredClone(character);
  assert.deepEqual(advanceCharacter(character, 0).events, []);
  for (const elapsed of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => advanceCharacter(character, elapsed), RangeError);
  }
  assert.deepEqual(character, before);
});
