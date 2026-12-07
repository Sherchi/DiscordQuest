import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type REST,
} from "discord.js";
import { buildCommandDefinitions, handleAutocomplete, handleCommand, registerCommands, type CharacterCommandsService } from "../bot/Commands";
import { buildCharacterEmbed } from "../bot/Views";
import { loadCharacter } from "../game/SaveLoad";
import { makeSave, temporarySave } from "./helpers";

interface Reply {
  content?: string;
  embeds?: EmbedBuilder[];
  flags?: number;
  allowedMentions?: { parse: string[] };
}

function command(name: string, values: Record<string, string> = {}, guildId: string | null = "111", userId = "222") {
  const messages: Reply[] = [];
  const mock = {
    commandName: name,
    guildId,
    user: { id: userId },
    deferred: false,
    replied: false,
    options: {
      getString(key: string, required = false) {
        const value = values[key];
        if (required && value === undefined) throw new Error(`Missing test option ${key}`);
        return value ?? null;
      },
    },
    async deferReply() { mock.deferred = true; },
    async reply(payload: Reply) { mock.replied = true; messages.push(payload); },
    async editReply(payload: Reply) { mock.replied = true; messages.push(payload); },
  };
  return { interaction: mock as unknown as ChatInputCommandInteraction, messages, mock };
}

test("command definitions expose only create and character with race/class autocomplete", () => {
  const definitions = buildCommandDefinitions().map(command => command.toJSON());
  assert.deepEqual(definitions.map(command => command.name), ["create", "character"]);
  const options = definitions[0]?.options;
  assert.ok(options);
  assert.deepEqual(options.map(option => option.name), ["name", "race", "class"]);
  assert.ok(options.every(option => option.required));
  assert.equal((options[1] as { autocomplete?: boolean }).autocomplete, true);
  assert.equal((options[2] as { autocomplete?: boolean }).autocomplete, true);
});

test("registration upserts only these two guild commands and does not bulk replace", async () => {
  const calls: { route: string; body: unknown }[] = [];
  const rest: Pick<REST, "post"> = {
    async post(route, options) { calls.push({ route, body: options?.body }); return {}; },
  };
  await registerCommands(rest, "111", "222");
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.route === "/applications/111/guilds/222/commands"));
  assert.deepEqual(calls.map(call => (call.body as { name: string }).name), ["create", "character"]);
});

test("create derives ownership from Discord and defers before doing service work", async () => {
  const request = command("create", { name: " Darwin ", race: "land squid", class: "battle-felon", userId: "spoofed", guildId: "spoofed" });
  const calls: unknown[] = [];
  const service: CharacterCommandsService = {
    async createPlayerCharacter(options, directory) {
      assert.equal(request.mock.deferred, true);
      calls.push({ options, directory });
      return makeSave().character;
    },
    async getPlayerCharacter() { throw new Error("Unexpected retrieval"); },
  };
  await handleCommand(request.interaction, "test-saves", service);
  assert.deepEqual(calls, [{ options: { guildId: "111", userId: "222", name: "Darwin", race: "Land Squid", class: "Battle-Felon" }, directory: "test-saves" }]);
  assert.equal(request.messages.at(-1)?.embeds?.length, 1);
  assert.deepEqual(request.messages.at(-1)?.allowedMentions, { parse: [] });
});

test("real command handlers create, preserve, and retrieve separate player saves", async t => {
  const { directory } = await temporarySave(t);
  const input = { name: "Darwin", race: "Land Squid", class: "Battle-Felon" };
  const create = command("create", input);
  await handleCommand(create.interaction, directory);
  const file = resolve(directory, "111", "222.json");
  const original = await loadCharacter(file);
  assert.ok(original);
  assert.equal(original.character.Traits.Name, "Darwin");
  const beforeDuplicate = await readFile(file, "utf8");
  const duplicate = command("create", { ...input, name: "Replacement" });
  await handleCommand(duplicate.interaction, directory);
  assert.match(duplicate.messages.at(-1)?.content ?? "", /already have a character/);
  assert.equal(await readFile(file, "utf8"), beforeDuplicate);
  const second = command("create", { ...input, name: "Mira" }, "111", "333");
  await handleCommand(second.interaction, directory);
  assert.equal((await loadCharacter(resolve(directory, "111", "333.json")))?.character.Traits.Name, "Mira");
  const read = command("character");
  await handleCommand(read.interaction, directory);
  assert.match(read.messages.at(-1)?.embeds?.[0]?.toJSON().title ?? "", /Darwin/);
  assert.equal((await loadCharacter(file))?.character.birthstamp, original.character.birthstamp);
});

test("viewing a missing character gives a creation prompt without creating a save", async t => {
  const { directory } = await temporarySave(t);
  const request = command("character");
  await handleCommand(request.interaction, directory);
  assert.match(request.messages.at(-1)?.content ?? "", /Use \/create/);
  assert.deepEqual(await readdir(directory), []);
});

test("DM requests and invalid creation input are rejected before storage", async t => {
  const { directory } = await temporarySave(t);
  const dm = command("create", {}, null);
  await handleCommand(dm.interaction, directory);
  assert.equal(dm.messages.at(-1)?.flags, MessageFlags.Ephemeral);
  assert.match(dm.messages.at(-1)?.content ?? "", /inside a server/);
  const invalid = command("create", { name: " ", race: "Unknown", class: "Unknown" });
  await handleCommand(invalid.interaction, directory);
  assert.equal(invalid.mock.deferred, false);
  assert.equal(invalid.messages.at(-1)?.flags, MessageFlags.Ephemeral);
  assert.deepEqual(await readdir(directory), []);
});

test("autocomplete filters canonical names without exposing stat metadata", async () => {
  let choices: { name: string; value: string }[] = [];
  let query = "SQUID";
  const interaction = {
    guildId: "111", commandName: "create",
    options: { getFocused: () => ({ name: "race", value: query }) },
    async respond(values: typeof choices) { choices = values; },
  } as unknown as AutocompleteInteraction;
  await handleAutocomplete(interaction);
  assert.deepEqual(choices, [{ name: "Land Squid", value: "Land Squid" }]);
  query = "";
  await handleAutocomplete(interaction);
  assert.ok(choices.length <= 25);
  assert.ok(choices.every(choice => !choice.value.includes("|")));
});

test("unexpected service errors give safe replies and leave internal details out of Discord", async t => {
  t.mock.method(console, "error", () => undefined);
  const request = command("character");
  const service: CharacterCommandsService = {
    async createPlayerCharacter() { throw new Error("Unexpected creation"); },
    async getPlayerCharacter() { throw new Error("private/internal/path.json"); },
  };
  await handleCommand(request.interaction, "test-saves", service);
  assert.match(request.messages.at(-1)?.content ?? "", /couldn't update/);
  assert.doesNotMatch(request.messages.at(-1)?.content ?? "", /private|internal|path/);
});

test("character sheets fit Discord limits, preserve state, and distinguish capacity from time", () => {
  const character = makeSave().character;
  character.Traits.Name = "Long name ".repeat(300);
  for (const key of Object.keys(character.Equips) as (keyof typeof character.Equips)[]) character.Equips[key] = "Impressive ".repeat(200);
  character.Spells = Array.from({ length: 100 }, (_, i) => [`Spell ${i}`, "M".repeat(200)]);
  character.Inventory.push(...Array.from({ length: 100 }, (_, i): [string, number] => [`loot ${i} ` + "x".repeat(100), i + 1]));
  character.TaskBar = { position: 5581, max: 6000 };
  const before = structuredClone(character);
  const embed = buildCharacterEmbed(character).toJSON();
  assert.deepEqual(character, before);
  assert.ok((embed.title?.length ?? 0) <= 256);
  assert.ok((embed.fields?.length ?? 0) <= 25);
  assert.ok(embed.fields?.every(field => field.value.length <= 1024));
  const strings = [embed.title ?? "", embed.description ?? "", embed.footer?.text ?? "", ...(embed.fields?.flatMap(field => [field.name, field.value]) ?? [])];
  assert.ok(strings.reduce((sum, value) => sum + value.length, 0) <= 6000);
  assert.match(embed.fields?.find(field => field.name === "Activity")?.value ?? "", /0\.4s remaining/);
  assert.ok(buildCharacterEmbed(makeSave().character).toJSON().fields?.find(field => field.name === "Inventory")?.value.includes("cubits"));
});

test("bot help and missing configuration exit before any Discord connection", () => {
  const env = { ...process.env };
  delete env.DISCORD_TOKEN;
  delete env.DISCORD_APPLICATION_ID;
  delete env.DISCORD_GUILD_ID;
  const cwd = resolve(__dirname, "..");
  const help = spawnSync(process.execPath, ["--import", "tsx", "bot/Bot.ts", "--help"], { cwd, env, encoding: "utf8", timeout: 10_000 });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /bot:register/);
  const missing = spawnSync(process.execPath, ["--import", "tsx", "bot/Bot.ts"], { cwd, env, encoding: "utf8", timeout: 10_000 });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Set DISCORD_TOKEN/);
  const registration = spawnSync(process.execPath, ["--import", "tsx", "bot/Bot.ts", "--register"], { cwd, env: { ...env, DISCORD_TOKEN: "validation-placeholder" }, encoding: "utf8", timeout: 10_000 });
  assert.notEqual(registration.status, 0);
  assert.match(registration.stderr, /Set DISCORD_APPLICATION_ID/);
});
