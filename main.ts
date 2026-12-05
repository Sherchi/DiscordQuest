import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { CharacterSave } from "./game/CharacterState";
import { createCharacter } from "./game/CreateCharacter";
import { advanceCharacter } from "./game/Progression";
import { loadCharacter, saveCharacter } from "./game/SaveLoad";

const UPDATE_INTERVAL_MS = 1000;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      save: { type: "string" },
      once: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log("Usage: npm start -- [--save path] [--once]");
    console.log("Default save: saves/character.json. --once catches up, saves, and exits.");
    return;
  }

  const filePath = resolve(values.save ?? "saves/character.json");
  const loaded = await loadCharacter(filePath);
  const now = Date.now();
  const save: CharacterSave = loaded ?? {
    schemaVersion: 1,
    lastSimulatedAtMs: now,
    character: createCharacter({
      name: "Darwin",
      race: "Land Squid",
      class: "Battle-Felon",
      seed: "example-character",
    }),
  };
  console.log(`${loaded ? "Loaded" : "Created"} ${save.character.Traits.Name}`);
  console.log(`Save: ${filePath}`);

  async function update(display: boolean): Promise<void> {
    // A backwards clock must not rewind the cursor or grant the same time twice.
    const through = Math.max(Date.now(), save.lastSimulatedAtMs);
    const elapsed = through - save.lastSimulatedAtMs;
    const result = advanceCharacter(save.character, elapsed);
    save.lastSimulatedAtMs = through;
    save.character.stamp = through;
    save.character.date = new Date(through).toString();
    await saveCharacter(filePath, save);
    if (display) {
      const character = save.character;
      const percent = character.TaskBar.max > 0
        ? Math.floor(100 * character.TaskBar.position / character.TaskBar.max)
        : 0;
      console.log(`Level ${character.Traits.Level} | ${character.kill} (${percent}%)`);
      for (const event of result.events.filter(event =>
        event.type !== "activity-started" && event.type !== "activity-completed",
      ).slice(-3)) console.log(`  ${event.message}`);
      if (result.droppedEvents > 0) console.log("  Showing recent events; all elapsed time was processed.");
    }
  }

  // Catch up before scheduling live updates. The old fixed one-hour boost is gone.
  await update(true);
  if (values.once) return;

  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log("Running. Press Ctrl+C to save and stop.");
  try {
    // Serial updates prevent overlapping writes. Actual elapsed time includes I/O.
    while (!controller.signal.aborted) {
      try {
        await delay(UPDATE_INTERVAL_MS, undefined, { signal: controller.signal });
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        break;
      }
      if (!controller.signal.aborted) await update(true);
    }
    await update(false);
    console.log("Character saved.");
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
