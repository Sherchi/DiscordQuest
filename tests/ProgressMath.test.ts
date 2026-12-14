import assert from "node:assert/strict";
import test from "node:test";
import { advanceProgress, getProgressSummary } from "@discordquest/game/ProgressMath";

test("progress summaries report empty, partial, and complete work", () => {
	assert.deepEqual(getProgressSummary(0, 100), {
		progress: 0, remaining: 100, percent: 0, completed: false,
	});
	assert.deepEqual(getProgressSummary(40, 100), {
		progress: 40, remaining: 60, percent: 40, completed: false,
	});
	assert.deepEqual(getProgressSummary(100, 100), {
		progress: 100, remaining: 0, percent: 100, completed: true,
	});
});

test("work advancement distinguishes partial, exact, and excess completion", () => {
	assert.deepEqual(advanceProgress(30, 100, 20), {
		progress: 50, remaining: 50, percent: 50, completed: false, overflow: 0,
	});
	assert.deepEqual(advanceProgress(80, 100, 20), {
		progress: 100, remaining: 0, percent: 100, completed: true, overflow: 0,
	});
	assert.deepEqual(advanceProgress(80, 100, 50), {
		progress: 100, remaining: 0, percent: 100, completed: true, overflow: 30,
	});
});

test("fractional work survives chunking within floating-point tolerance", () => {
	const whole = advanceProgress(0, 100, 10);
	let progress = 0;
	for (let i = 0; i < 60; i++) {
		progress = advanceProgress(progress, 100, 10 / 60).progress;
	}
	assert.ok(Math.abs(whole.progress - progress) < 1e-12);
});

test("the same arithmetic works for independent quest and upgrade bars", () => {
	const quest = { progress: 80, target: 100 };
	const upgrade = { progress: 10, target: 200 };
	const questResult = advanceProgress(quest.progress, quest.target, 50);
	const upgradeResult = advanceProgress(upgrade.progress, upgrade.target, 50);
	assert.equal(questResult.overflow, 30);
	assert.equal(upgradeResult.progress, 60);
	assert.equal(upgradeResult.completed, false);
	assert.deepEqual(quest, { progress: 80, target: 100 });
	assert.deepEqual(upgrade, { progress: 10, target: 200 });
});

test("zero work preserves progress and completed bars return additional work", () => {
	assert.equal(advanceProgress(30, 100, 0).progress, 30);
	assert.equal(advanceProgress(100, 100, 12).overflow, 12);
});

test("invalid progress, target, amount, and overflowing arithmetic are rejected", () => {
	for (const [progress, target] of [
		[-1, 100], [101, 100], [NaN, 100], [Infinity, 100],
		[0, 0], [0, -1], [0, NaN], [0, Infinity],
	] as const) {
		assert.throws(() => getProgressSummary(progress, target), RangeError);
	}
	for (const amount of [-1, NaN, Infinity]) {
		assert.throws(() => advanceProgress(0, 100, amount), RangeError);
	}
	assert.throws(() => advanceProgress(Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE), RangeError);
});
