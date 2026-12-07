import { escapeMarkdown, MessageFlags, type APIEmbed, type InteractionReplyOptions } from "discord.js";
import type { CharacterState, ProgressState } from "../game/CharacterState";

export type EmbedPayload = APIEmbed;
export type ReplyPayload = InteractionReplyOptions;

// 1. Export: buildCharacterEmbed
// Formatting reads a snapshot; it never advances or changes the character.
export function buildCharacterEmbed(character: CharacterState): EmbedPayload {
  const stats = character.Stats;
  const gold = character.Inventory.find(([name]) => name === "Gold")?.[1] ?? 0;
  return fitEmbed({
    color: 0x7e57c2,
    title: `${character.Traits.Name} — Level ${character.Traits.Level}`,
    description: `${character.Traits.Race} • ${character.Traits.Class}`,
    fields: [
      { name: "Activity", value: `${character.kill}\n${formatProgress(character.TaskBar, "ms")}` },
      { name: "Stats", value: `STR ${stats.STR}  CON ${stats.CON}  DEX ${stats.DEX}\nINT ${stats.INT}  WIS ${stats.WIS}  CHA ${stats.CHA}\nHP Max ${stats["HP Max"]}  MP Max ${stats["MP Max"]}` },
      { name: "Experience", value: formatProgress(character.ExpBar, "XP"), inline: true },
      { name: "Gold", value: String(gold), inline: true },
      { name: "Equipment", value: formatEquipment(character) },
      { name: "Spell book", value: formatSpells(character) },
      { name: "Inventory", value: formatInventory(character) },
      { name: "Personal quest", value: formatQuestHistory(character) },
      { name: "Plot", value: `${character.bestplot}\n${formatProgress(character.PlotBar, "seconds")}` },
    ],
    footer: { text: "Progress accrues automatically. Use /character for a fresh snapshot." },
    timestamp: new Date(character.stamp).toISOString(),
  });
}

// 2. Deferred in the UML: buildGuildEmbed.

// 3. Export: buildErrorReply
export function buildErrorReply(error: unknown): ReplyPayload {
  let content = "I couldn't complete that request. Use /character to check your character, then try again.";
  if (error instanceof Error) {
    if (error.message === "You already have a character in this server.") {
      content = "You already have a character here. Use /character to view it.";
    } else if ([
      "Use these commands inside a server.",
      "This build supports /create and /character.",
      "Enter a name of 1–80 characters and choose a valid race and class.",
    ].includes(error.message)) {
      content = error.message;
    }
  }
  return { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

// 4. Private helper: formatProgress
function formatProgress(bar: ProgressState, unit: string): string {
  if (unit === "cubits") return `${bar.position}/${bar.max} cubits`;
  const fraction = bar.max > 0 ? Math.max(0, Math.min(1, bar.position / bar.max)) : 0;
  const filled = Math.floor(fraction * 10);
  const meter = `${"▰".repeat(filled)}${"▱".repeat(10 - filled)} ${Math.floor(fraction * 100)}%`;
  if (unit === "ms") {
    const seconds = Math.max(0, bar.max - bar.position) / 1000;
    return `${meter}\n${seconds.toFixed(1)}s remaining`;
  }
  return `${bar.position}/${bar.max} ${unit}\n${meter}`;
}

// 5. Private helper: formatEquipment
function formatEquipment(character: CharacterState): string {
  return Object.entries(character.Equips)
    .filter(([, item]) => item)
    .map(([slot, item]) => `${slot}: ${item}`)
    .join("\n") || "None yet";
}

// 6. Private helper: formatInventory
function formatInventory(character: CharacterState): string {
  const inventory = character.Inventory.filter(([name]) => name !== "Gold");
  const rows = inventory.slice(0, 20).map(([name, quantity]) => `${quantity} × ${name}`);
  if (inventory.length > 20) rows.push(`… ${inventory.length - 20} more items`);
  return `Load: ${formatProgress(character.EncumBar, "cubits")}\n${rows.join("\n") || "Empty"}`;
}

// 7. Private helper: formatSpells
function formatSpells(character: CharacterState): string {
  const rows = character.Spells.slice(0, 20).map(([name, rank]) => `${name} ${rank}`);
  if (character.Spells.length > 20) rows.push(`… ${character.Spells.length - 20} more spells`);
  return rows.join("\n") || "None yet";
}

// 8. Private helper: formatQuestHistory
function formatQuestHistory(character: CharacterState): string {
  const quests = character.Quests.slice(-4);
  const rows = quests.map((quest, index) => `${index === quests.length - 1 ? "Current:" : "Completed:"} ${quest}`);
  return `${rows.join("\n") || "No quest yet"}\n${formatProgress(character.QuestBar, "seconds")}`;
}

// 9. Private helper: fitEmbed
function fitEmbed(payload: EmbedPayload): EmbedPayload {
  let budget = 6000;
  const fitText = (value: string, limit: number): string => {
    const text = escapeMarkdown(value);
    const length = Math.max(0, Math.min(limit, budget));
    const result = text.length <= length ? text : `${text.slice(0, Math.max(0, length - 1))}${length ? "…" : ""}`;
    budget -= result.length;
    return result;
  };

  const result: EmbedPayload = {
    color: payload.color ?? 0x7e57c2,
    title: fitText(payload.title ?? "Character", 256),
    description: fitText(payload.description ?? "", 200),
  };
  if (payload.timestamp) result.timestamp = payload.timestamp;
  if (payload.footer) result.footer = { text: fitText(payload.footer.text, 2048) };
  const fields: NonNullable<APIEmbed["fields"]> = [];
  for (const field of (payload.fields ?? []).slice(0, 25)) {
    if (budget < 2) break;
    const name = fitText(field.name || "Info", Math.min(256, budget - 1));
    const value = fitText(field.value || "—", 1024);
    fields.push({ ...field, name, value });
  }
  result.fields = fields;
  return result;
}
