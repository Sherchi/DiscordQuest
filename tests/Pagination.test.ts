import assert from "node:assert/strict";
import test from "node:test";
import { MessageFlags, type APIEmbed, type ButtonInteraction, type ChatInputCommandInteraction } from "discord.js";
import { createPagination } from "../apps/bot/src/Pagination";
import { buildCharacterPages } from "../apps/bot/src/Views";
import { GameError } from "@discordquest/game/Error";
import { makeSave } from "./helpers";

interface Payload {
	embeds?: APIEmbed[];
	components?: { toJSON(): { components: { custom_id?: string; disabled?: boolean }[] } }[];
	content?: string;
	flags?: number;
}

function openInteraction() {
	const messages: Payload[] = [];
	return { messages, interaction: {
		guildId: "111", user: { id: "222" },
		async editReply(payload: Payload) { messages.push(payload); return { id: "message-1" }; },
	} as unknown as ChatInputCommandInteraction };
}

function button(customId: string, userId = "222", guildId = "111", messageId = "message-1") {
	const edits: Payload[] = [], replies: Payload[] = [], followUps: Payload[] = [];
	let deferred = false;
	return { edits, replies, followUps, get deferred() { return deferred; }, interaction: {
		customId, guildId, user: { id: userId }, message: { id: messageId },
		async deferUpdate() { deferred = true; },
		async editReply(payload: Payload) { assert.equal(deferred, true); edits.push(payload); },
		async reply(payload: Payload) { replies.push(payload); },
		async followUp(payload: Payload) { followUps.push(payload); },
	} as unknown as ButtonInteraction };
}

function component(payload: Payload, index: number) { return payload.components![0]!.toJSON().components[index]!; }

test("arrows edit one cached page, boundaries disable correctly, and Refresh alone reloads data", async () => {
	const api = createPagination();
	const opened = openInteraction();
	let reloads = 0;
	await api.open(opened.interaction, [{ title: "First" }, { title: "Second" }], async () => { reloads++; return [{ title: "Updated" }]; });
	const first = opened.messages[0]!;
	assert.equal(component(first, 0).disabled, true);
	assert.equal(component(first, 2).disabled, false);
	const next = button(component(first, 2).custom_id!);
	await api.handleButton(next.interaction);
	assert.equal(next.edits[0]?.embeds?.[0]?.title, "Second");
	assert.equal(component(next.edits[0]!, 2).disabled, true);
	assert.equal(reloads, 0);
	const refresh = button(component(next.edits[0]!, 3).custom_id!);
	await api.handleButton(refresh.interaction);
	assert.equal(reloads, 1);
	assert.equal(refresh.edits[0]?.embeds?.[0]?.title, "Updated");
});

test("controls reject another user, guild, message, malformed ID, and expired session", async () => {
	let now = 0;
	const api = createPagination({ now: () => now, ttlMs: 100 });
	const opened = openInteraction();
	await api.open(opened.interaction, [{ title: "First" }, { title: "Second" }], async () => { throw new Error("Must not reload"); });
	const id = component(opened.messages[0]!, 2).custom_id!;
	for (const request of [button(id, "333"), button(id, "222", "999"), button(id, "222", "111", "other-message"), button(id.replace(/:1$/, ":999")), button("dq:bad")]) {
		await api.handleButton(request.interaction);
		assert.equal(request.edits.length, 0);
		assert.equal(request.replies[0]?.flags, MessageFlags.Ephemeral);
	}
	now = 101;
	const expired = button(id);
	await api.handleButton(expired.interaction);
	assert.match(expired.replies[0]?.content ?? "", /expired/);
});

test("rapid clicks serialize; refresh errors keep the existing sheet and give a safe ephemeral response", async () => {
	const api = createPagination();
	const opened = openInteraction();
	let release!: () => void;
	const waiting = new Promise<void>((resolve) => { release = resolve; });
	await api.open(opened.interaction, [{ title: "First" }, { title: "Second" }], async () => { await waiting; throw new GameError("UPDATING", "private details"); });
	const payload = opened.messages[0]!;
	const refresh = button(component(payload, 3).custom_id!);
	const next = button(component(payload, 2).custom_id!);
	const first = api.handleButton(refresh.interaction);
	const second = api.handleButton(next.interaction);
	await Promise.resolve();
	assert.equal(next.edits.length, 0);
	release();
	await Promise.all([first, second]);
	assert.match(refresh.followUps[0]?.content ?? "", /catching up/);
	assert.doesNotMatch(refresh.followUps[0]?.content ?? "", /private/);
	assert.equal(next.edits[0]?.embeds?.[0]?.title, "Second");
	api.clear();
	const old = button(component(payload, 2).custom_id!);
	await api.handleButton(old.interaction);
	assert.match(old.replies[0]?.content ?? "", /expired/);
});

test("large sheets split all inventory and spell rows into Discord-sized pages without changing character state", () => {
	const character = makeSave().character;
	character.Inventory.push(...Array.from({ length: 100 }, (_, i): [string, number] => [`UniqueLoot${i} ` + "x".repeat(100), i]));
	character.Spells = Array.from({ length: 100 }, (_, i): [string, string] => [`UniqueSpell${i}`, "CLXXIV"]);
	const before = structuredClone(character);
	const pages = buildCharacterPages(character);
	assert.ok(pages.length > 5);
	const text = pages.flatMap((p) => p.fields?.map((f) => f.value) ?? []).join("");
	assert.ok(text.includes("UniqueLoot99"));
	assert.ok(text.includes("UniqueSpell99"));
	for (const page of pages) {
		assert.ok(page.fields!.every((field) => field.value.length <= 1024));
		assert.ok([page.title ?? "", page.description ?? "", ...page.fields!.flatMap((f) => [f.name, f.value])].reduce((sum, s) => sum + s.length, 0) < 5701);
	}
	assert.deepEqual(character, before);
});
