import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { CharacterSave } from "./CharacterState";
import { K } from "./GameData";

export class InvalidSaveError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "InvalidSaveError";
  }
}

/** Return null only when the file does not exist. Invalid saves are errors. */
export async function loadCharacter(filePath: string): Promise<CharacterSave | null> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return null;
    throw error;
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InvalidSaveError(`Cannot parse save file ${filePath}`, { cause: error });
  }
  try {
    assertCharacterSave(value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new InvalidSaveError(`Invalid save file ${filePath}: ${reason}`, { cause: error });
  }
  return value;
}

/**
 * Write a complete snapshot to a separate file, then rename it over the save.
 * The caller owns simulation timestamps; writing alone does not change them.
 * Use one running process per save file until storage supports concurrent writers.
 */
export async function saveCharacter(filePath: string, save: CharacterSave): Promise<void> {
  assertCharacterSave(save);
  const text = JSON.stringify(save, null, 2) + "\n";
  await mkdir(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
    await rename(temporary, filePath);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

/** Runtime checks are necessary because TypeScript types do not validate JSON. */
export function assertCharacterSave(value: unknown): asserts value is CharacterSave {
  const save = record(value, "save");
  if (save.schemaVersion !== 1) {
    fail("schemaVersion must be 1; a different version needs an explicit migration");
  }
  integer(save.lastSimulatedAtMs, "lastSimulatedAtMs");
  const character = record(save.character, "character");

  const traits = record(character.Traits, "Traits");
  for (const key of ["Name", "Race", "Class"] as const) string(traits[key], `Traits.${key}`);
  integer(traits.Level, "Traits.Level", 1);
  const stats = record(character.Stats, "Stats");
  for (const key of K.Stats) integer(stats[key], `Stats.${key}`);
  if (stats.seed !== undefined) randomState(stats.seed, "Stats.seed");
  if (stats.best !== undefined && !K.PrimeStats.some(key => key === stats.best)) {
    fail("Stats.best must name a primary stat");
  }
  const equipment = record(character.Equips, "Equips");
  for (const key of K.Equips) string(equipment[key], `Equips.${key}`);

  const inventory = array(character.Inventory, "Inventory");
  const itemNames = new Set<string>();
  for (const [index, value] of inventory.entries()) {
    const item = pair(value, `Inventory[${index}]`);
    const name = string(item[0], `Inventory[${index}][0]`);
    integer(item[1], `Inventory[${index}][1]`);
    if (itemNames.has(name)) fail(`Inventory contains duplicate item ${name}`);
    itemNames.add(name);
  }
  if (!Array.isArray(inventory[0]) || inventory[0][0] !== "Gold") {
    fail("Inventory must begin with the Gold entry");
  }
  const spellNames = new Set<string>();
  for (const [index, value] of array(character.Spells, "Spells").entries()) {
    const spell = pair(value, `Spells[${index}]`);
    const name = string(spell[0], `Spells[${index}][0]`);
    const rank = string(spell[1], `Spells[${index}][1]`);
    if (!/^(?:N|[MDCLXVIAT]+)$/.test(rank)) fail(`Invalid Roman spell rank ${rank}`);
    if (spellNames.has(name)) fail(`Spells contains duplicate spell ${name}`);
    spellNames.add(name);
  }

  for (const name of ["TaskBar", "ExpBar", "QuestBar", "PlotBar", "EncumBar"] as const) {
    const bar = record(character[name], name);
    const position = finite(bar.position, `${name}.position`);
    const max = finite(bar.max, `${name}.max`);
    if (name !== "TaskBar" && max === 0) fail(`${name}.max must be positive`);
    if (position > max) fail(`${name}.position cannot exceed max`);
    if (bar.percent !== undefined && finite(bar.percent, `${name}.percent`) > 100) {
      fail(`${name}.percent cannot exceed 100`);
    }
    if (bar.remaining !== undefined) finite(bar.remaining, `${name}.remaining`);
    for (const key of ["time", "hint"] as const) {
      if (bar[key] !== undefined) string(bar[key], `${name}.${key}`);
    }
  }

  for (const key of ["task", "kill", "bestplot", "questmonster", "bestequip", "beststat", "birthday", "date"] as const) {
    string(character[key], key);
  }
  for (const key of ["tasks", "elapsed", "act", "birthstamp", "stamp"] as const) integer(character[key], key);
  strings(character.Quests, "Quests");
  const queue = strings(character.queue, "queue");
  for (const task of queue) {
    const [kind, seconds, description] = task.split("|");
    const duration = Number(seconds);
    if ((kind !== "task" && kind !== "plot") || !Number.isSafeInteger(duration) || duration <= 0 || !description) {
      fail(`Invalid queued activity ${task}`);
    }
  }
  randomState(character.seed, "seed");
  randomState(character.dna, "dna");
  if (character.questmonsterindex !== undefined) {
    integer(character.questmonsterindex, "questmonsterindex");
  }
  if (character.questmonster && (
    typeof character.questmonsterindex !== "number" ||
    K.Monsters[character.questmonsterindex] === undefined
  )) fail("A monster quest needs a valid questmonsterindex");

  for (const key of ["bestquest", "bestspell", "saveName", "motto", "guild"] as const) {
    if (character[key] !== undefined) string(character[key], key);
  }
  if (character.log !== undefined) {
    for (const value of Object.values(record(character.log, "log"))) string(value, "log entry");
  }
  if (character.online !== undefined) {
    const online = record(character.online, "online");
    string(online.realm, "online.realm");
    string(online.host, "online.host");
    if (online.passkey !== undefined && !Number.isSafeInteger(online.passkey)) fail("online.passkey must be an integer");
  }
}

function fail(message: string): never {
  throw new InvalidSaveError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) fail(`${name} must be an object`);
  return value;
}

function string(value: unknown, name: string): string {
  if (typeof value !== "string") fail(`${name} must be a string`);
  return value;
}

function finite(value: unknown, name: string, minimum = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum) {
    fail(`${name} must be a finite number >= ${minimum}`);
  }
  return value;
}

function integer(value: unknown, name: string, minimum = 0): number {
  const number = finite(value, name, minimum);
  if (!Number.isSafeInteger(number)) fail(`${name} must be a safe integer`);
  return number;
}

function array(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) fail(`${name} must be an array`);
  return value;
}

function strings(value: unknown, name: string): string[] {
  const items = array(value, name);
  return items.map((item, index) => string(item, `${name}[${index}]`));
}

function pair(value: unknown, name: string): unknown[] {
  const values = array(value, name);
  if (values.length !== 2) fail(`${name} must be a two-element tuple`);
  return values;
}

function randomState(value: unknown, name: string): void {
  const values = array(value, name);
  if (values.length !== 4) fail(`${name} must contain four generator-state numbers`);
  for (let index = 0; index < 3; index++) {
    if (finite(values[index], `${name}[${index}]`) >= 1) fail(`${name}[${index}] must be less than 1`);
  }
  integer(values[3], `${name}[3]`);
}
