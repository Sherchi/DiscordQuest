import assert from "node:assert/strict";
import test from "node:test";
import { GK, getGuildQuestDefinition, getQuestCost } from "@discordquest/game/GuildQuestData";

test("the 100 existing names resolve to stable unique IDs in opening order", () => {
	assert.equal(GK.Quests.length, 100);
	const ids = new Set<string>();
	for (const [index, name] of GK.Quests.entries()) {
		const definition = getGuildQuestDefinition(`guild-quest-${index + 1}`, 1);
		assert.ok(definition);
		assert.equal(definition.name, name);
		assert.equal(definition.contribution, getQuestCost(1));
		ids.add(definition.id);
	}
	assert.equal(ids.size, 100);
	assert.equal(getGuildQuestDefinition("unknown", 1), undefined);
	assert.equal(getGuildQuestDefinition("guild-quest-101", 1), undefined);
});

test("quest cost retains the uploaded guild-level formula", () => {
	for (const level of [1, 2, 3, 10, 20, 100]) {
		assert.equal(getQuestCost(level), Math.round((20 + Math.pow(1.2, Math.max(1, level / 2))) * 60));
	}
	assert.equal(getQuestCost(1), 1272);
	assert.equal(getQuestCost(20), 1572);
});

test("level-aware lookups return independent prices without mutating shared content", () => {
	const before = JSON.stringify(GK);
	const first = getGuildQuestDefinition("guild-quest-1", 1);
	const later = getGuildQuestDefinition("guild-quest-1", 20);
	assert.ok(first);
	assert.ok(later);
	assert.notStrictEqual(first, later);
	assert.equal(first.contribution, 1272);
	assert.equal(later.contribution, 1572);
	assert.equal(first.contribution, 1272);
	assert.equal(JSON.stringify(GK), before);
});

test("quest pricing rejects invalid levels and a non-finite cost", () => {
	for (const level of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
		assert.throws(() => getQuestCost(level), RangeError);
	}
});
