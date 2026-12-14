import {
	ApplicationIntegrationType,
	InteractionContextType,
	SlashCommandBuilder,
	MessageFlags,
	type AutocompleteInteraction,
	type ChatInputCommandInteraction,
	type Client,
	type ButtonInteraction,
	type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { PlayerKey } from "@discordquest/game/CharacterService";
import { K } from "@discordquest/game/GameData";
import type { BotServices } from "./Bot";
import { buildCharacterPages, buildGuildPages, buildLeaderboardPages, buildErrorReply, buildHelpPages } from "./Views";
import { createPagination } from "./Pagination";
import { GUILD_UPGRADES } from "@discordquest/game/GuildUpgradeData";
import { GameError } from "@discordquest/game/Error";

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
		new SlashCommandBuilder()
			.setName("guild").setDescription("View your server guild, quests, and projects")
			.setContexts(InteractionContextType.Guild).setIntegrationTypes(ApplicationIntegrationType.GuildInstall).toJSON(),
		new SlashCommandBuilder()
			.setName("leaderboard").setDescription("Rank this server's characters by earned guild contribution")
			.setContexts(InteractionContextType.Guild).setIntegrationTypes(ApplicationIntegrationType.GuildInstall).toJSON(),
		new SlashCommandBuilder()
			.setName("upgrade").setDescription("Start a passive guild upgrade project")
			.setContexts(InteractionContextType.Guild).setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
			.addStringOption((option) => option.setName("name").setDescription("Project to research").setRequired(true)
				.addChoices(...GUILD_UPGRADES.map((upgrade) => ({ name: upgrade.name, value: upgrade.id })))).toJSON(),
		new SlashCommandBuilder()
			.setName("help")
			.setDescription("View Available Commands and Usage")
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
		} else if (interaction.commandName === "guild") {
			await handleGuild(interaction, services);
		} else if (interaction.commandName === "leaderboard") {
			await handleLeaderboard(interaction, services);
		} else if (interaction.commandName === "upgrade") {
			await handleUpgrade(interaction, services);
		} else if (interaction.commandName === "help") {
			await handleHelp(interaction, services);
		} else {
			throw new GameError("INVALID_OPTION", "Unknown game command.");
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

// 5. Export: handleButton — component events use the same lifecycle routing.
export async function handleButton(interaction: ButtonInteraction, services: BotServices): Promise<void> {
	services.pages ??= createPagination();
	await services.pages.handleButton(interaction);
}

// 6. Private helper: handleCreate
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

	await interaction.deferReply({
		flags: MessageFlags.Ephemeral,
	});
	await ensureGuild(interaction, services);
	const character = await services.characters.createPlayerCharacter({
		...player, name, race, class: characterClass,
	});
	services.pages ??= createPagination();
	await services.pages.open(interaction, buildCharacterPages(character), async () => {
		const current = await services.characters.getPlayerCharacter(player);
		if (!current) throw new GameError("INVALID_OPTION", "Character no longer available.");
		return buildCharacterPages(current);
	});
}

// 7. Private helper: handleCharacter
async function handleCharacter(
	interaction: CommandInteraction,
	services: BotServices,
): Promise<void> {
	const player = getGuildContext(interaction);
	await interaction.deferReply({
		flags: MessageFlags.Ephemeral,
	});
	await ensureGuild(interaction, services);
	const character = await services.characters.getPlayerCharacter(player);
	if (!character) {
		await interaction.editReply({
			content: "You don't have a character in this server yet. Use /create to make one.",
			allowedMentions: noMentions,
		});
		return;
	}

	services.pages ??= createPagination();
	await services.pages.open(interaction, buildCharacterPages(character), async () => {
		const current = await services.characters.getPlayerCharacter(player);
		if (!current) throw new GameError("INVALID_OPTION", "Character no longer available.");
		return buildCharacterPages(current);
	});
}

// 8. Private helper: handleGuild
async function handleGuild(interaction: CommandInteraction, services: BotServices): Promise<void> {
	getGuildContext(interaction);
	await interaction.deferReply();
	await ensureGuild(interaction, services);
	if (!services.guilds) throw new GameError("INVALID_OPTION", "Guild services are not configured.");
	const guilds = services.guilds;
	const guildId = interaction.guildId!;
	services.pages ??= createPagination();
	await services.pages.open(interaction, buildGuildPages(await guilds.getGuild(guildId)), async () => buildGuildPages(await guilds.getGuild(guildId)));
}

// 9. Private helper: handleLeaderboard
async function handleLeaderboard(interaction: CommandInteraction, services: BotServices): Promise<void> {
	const { guildId } = getGuildContext(interaction);
	await interaction.deferReply();
	await ensureGuild(interaction, services);
	if (!services.guilds) throw new GameError("INVALID_OPTION", "Guild services are not configured.");
	const guilds = services.guilds;
	services.pages ??= createPagination();
	await services.pages.open(interaction, buildLeaderboardPages(await guilds.getLeaderboard(guildId)),
		async () => buildLeaderboardPages(await guilds.getLeaderboard(guildId)));
}

// Deferred: handleGoal, until optional goal selection has rules.

// 10. Private helper: handleUpgrade
async function handleUpgrade(interaction: CommandInteraction, services: BotServices): Promise<void> {
	const player = getGuildContext(interaction);
	const upgradeId = interaction.options.getString("name", true);
	await interaction.deferReply();
	await ensureGuild(interaction, services);
	if (!services.guilds) throw new GameError("INVALID_OPTION", "Guild services are not configured.");
	const guilds = services.guilds;
	const snapshot = await guilds.startUpgrade(player, upgradeId);
	services.pages ??= createPagination();
	await services.pages.open(interaction, buildGuildPages(snapshot), async () => buildGuildPages(await guilds.getGuild(player.guildId)));
}

// 11. Private helper: handleHelp
async function handleHelp(
	interaction: CommandInteraction,
	services: BotServices,
): Promise<void> {
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });

	const pages = buildHelpPages();

	services.pages ??= createPagination();
	await services.pages.open(interaction, pages, async () => pages);
}

// 12. Private helper: getGuildContext
// PlayerKey identifies the current actor; role-based management remains deferred.
// Discord IDs come from the interaction, never command options.
function getGuildContext(interaction: CommandInteraction): PlayerKey {
	if (!interaction.guildId) throw new Error("Use these commands inside a server.");
	return { guildId: interaction.guildId, userId: interaction.user.id };
}


// 13. Private helper: replyFailure
async function replyFailure(
	interaction: CommandInteraction,
	error: unknown,
): Promise<void> {
	const expected = error instanceof GameError || error instanceof Error && [
		invalidInput,
		"Use these commands inside a server.",
		"This build supports /create and /character.",
		"You already have a character in this server.",
	].includes(error.message);
	if (!expected) {
		console.error("Game command failed.", {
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

// 14. Private helper: ensureGuild
async function ensureGuild(interaction: CommandInteraction, services: BotServices): Promise<void> {
	if (services.guilds && interaction.guildId) {
		await services.guilds.ensureGuild(interaction.guildId, interaction.guild?.name ?? `Server ${interaction.guildId}`);
	}
}
