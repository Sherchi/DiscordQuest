import {
  ApplicationIntegrationType,
  InteractionContextType,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { PlayerKey } from "../game/CharacterService";
import { K } from "../game/GameData";
import type { BotServices } from "./Bot";
import { buildCharacterEmbed, buildErrorReply } from "./Views";

export type CommandDefinition = RESTPostAPIChatInputApplicationCommandsJSONBody;
type DiscordClient = Client;
type CommandInteraction = ChatInputCommandInteraction;

const noMentions = { parse: [] };
const races = K.Races.map((entry) => entry.split("|")[0]!);
const classes = K.Klasses.map((entry) => entry.split("|")[0]!);
const invalidInput = "Enter a name of 1–80 characters and choose a valid race and class.";

// 1. Export: buildCommandDefinitions
export function buildCommandDefinitions(): CommandDefinition[] {
  return [
    new SlashCommandBuilder()
      .setName("create")
      .setDescription("Create your character in this server")
      .setContexts(InteractionContextType.Guild)
      .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
      .addStringOption((option) => option.setName("name")
        .setDescription("Your character's name").setRequired(true)
        .setMinLength(1).setMaxLength(80))
      .addStringOption((option) => option.setName("race")
        .setDescription("Choose a race").setRequired(true).setAutocomplete(true))
      .addStringOption((option) => option.setName("class")
        .setDescription("Choose a class").setRequired(true).setAutocomplete(true))
      .toJSON(),
    new SlashCommandBuilder()
      .setName("character")
      .setDescription("View your character")
      .setContexts(InteractionContextType.Guild)
      .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
      .toJSON(),
  ];
}

// 2. Export: registerCommands
export async function registerCommands(
  client: DiscordClient,
  definitions: CommandDefinition[],
): Promise<void> {
  if (!client.isReady()) throw new Error("The Discord client is not ready.");

  // Use the logged-in application's ID. Upsert individually to preserve
  // unrelated application commands; the UML calls this once during onReady.
  for (const definition of definitions) {
    await client.application.commands.create(definition);
  }
}

// 3. Export: handleCommand
export async function handleCommand(
  interaction: CommandInteraction,
  services: BotServices,
): Promise<void> {
  try {
    getGuildContext(interaction);
    if (interaction.commandName === "create") {
      await handleCreate(interaction, services);
    } else if (interaction.commandName === "character") {
      await handleCharacter(interaction, services);
    } else {
      throw new Error("This build supports /create and /character.");
    }
  } catch (error) {
    await replyFailure(interaction, error);
  }
}

// 4. Export: handleAutocomplete
export async function handleAutocomplete(
  interaction: AutocompleteInteraction,
): Promise<void> {
  if (!interaction.guildId || interaction.commandName !== "create") {
    await interaction.respond([]);
    return;
  }

  const focused = interaction.options.getFocused(true);
  const options = focused.name === "race" ? races : focused.name === "class" ? classes : [];
  const query = String(focused.value).trim().toLowerCase();
  await interaction.respond(options
    .filter((name) => name.toLowerCase().includes(query))
    .slice(0, 25)
    .map((name) => ({ name, value: name })));
}

// 5. Private helper: handleCreate
async function handleCreate(
  interaction: CommandInteraction,
  services: BotServices,
): Promise<void> {
  const player = getGuildContext(interaction);
  const name = interaction.options.getString("name", true).trim();
  const raceInput = interaction.options.getString("race", true).trim().toLowerCase();
  const classInput = interaction.options.getString("class", true).trim().toLowerCase();
  const race = races.find((value) => value.toLowerCase() === raceInput);
  const characterClass = classes.find((value) => value.toLowerCase() === classInput);

  if (!name || name.length > 80 || !race || !characterClass) {
    throw new Error(invalidInput);
  }

  await interaction.deferReply();
  const character = await services.characters.createPlayerCharacter({
    ...player, name, race, class: characterClass,
  });
  await interaction.editReply({
    embeds: [buildCharacterEmbed(character)], allowedMentions: noMentions,
  });
}

// 6. Private helper: handleCharacter
async function handleCharacter(
  interaction: CommandInteraction,
  services: BotServices,
): Promise<void> {
  const player = getGuildContext(interaction);
  await interaction.deferReply();
  const character = await services.characters.getPlayerCharacter(player);
  if (!character) {
    await interaction.editReply({
      content: "You don't have a character in this server yet. Use /create to make one.",
      allowedMentions: noMentions,
    });
    return;
  }

  await interaction.editReply({
    embeds: [buildCharacterEmbed(character)], allowedMentions: noMentions,
  });
}

// 7–9. Deferred in the UML: handleGuild, handleGoal, handleUpgrade.

// 10. Private helper: getGuildContext
// Character-only phase: PlayerKey replaces the future GuildActor permission
// object. Discord IDs still come from the interaction, never command options.
function getGuildContext(interaction: CommandInteraction): PlayerKey {
  if (!interaction.guildId) throw new Error("Use these commands inside a server.");
  return { guildId: interaction.guildId, userId: interaction.user.id };
}

// 11. Private helper: replyFailure
async function replyFailure(
  interaction: CommandInteraction,
  error: unknown,
): Promise<void> {
  const expected = error instanceof Error && [
    invalidInput,
    "Use these commands inside a server.",
    "This build supports /create and /character.",
    "You already have a character in this server.",
  ].includes(error.message);
  if (!expected) {
    console.error("Character command failed.", {
      type: error instanceof Error ? error.constructor.name : typeof error,
    });
  }

  const reply = buildErrorReply(error);
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({
      content: reply.content ?? "The request failed. Please try again.",
      embeds: [], allowedMentions: noMentions,
    });
  } else {
    await interaction.reply(reply);
  }
}
