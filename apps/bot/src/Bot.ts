import {
	Client,
	DiscordAPIError,
	Events,
	GatewayIntentBits,
	Partials,
	type Interaction,
	type Guild,
} from "discord.js";
import type { BotConfig } from "../config";
import { ConfigurationError } from "@discordquest/config";
import type { CharacterServiceApi } from "@discordquest/game/CharacterService";
import type { GuildServiceApi } from "@discordquest/game/GuildService";
import { createPagination, type PaginationApi } from "./Pagination";
import {
	buildCommandDefinitions,
	registerCommands,
	handleCommand,
	handleAutocomplete,
	handleButton,
} from "./Commands";

// Names used in the UML, mapped to discord.js types.
type DiscordClient = Client;
type DiscordInteraction = Interaction;

export interface BotServices {
	suspendGuild?(guildId: string): Promise<void>;
	membership?: {
		reconcile(): Promise<void>;
		verify(guildId: string, userId: string): Promise<void>;
	};
	characters: CharacterServiceApi;
	guilds?: GuildServiceApi;
	pages?: PaginationApi;
}

export interface BotHandle {
	client: DiscordClient;
	services: BotServices;
	pending: Set<Promise<void>>;
	stopping: boolean;
	stopPromise: Promise<void> | null;
}

// 1. Export: startBot
export async function startBot(
	config: BotConfig,
	services: BotServices,
): Promise<BotHandle> {
	const client = new Client({
		intents: services.membership ? [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] : [GatewayIntentBits.Guilds],
		partials: services.membership ? [Partials.GuildMember] : [],
		allowedMentions: { parse: [] },
	});

	const handle: BotHandle = {
		client,
		services: { ...services, pages: services.pages ?? createPagination() },
		pending: new Set<Promise<void>>(),
		stopping: false,
		stopPromise: null,
	};


	// Resolve after both ClientReady and onReady's command registration.
	// Register this listener before logging in so the event cannot be missed.
	const ready = new Promise<void>((resolve, reject) => {
		client.once(Events.ClientReady, (readyClient) => {
			if (config.applicationId && readyClient.application.id !== config.applicationId) {
				reject(new ConfigurationError("Bot application does not match DEV_DISCORD_CLIENT_ID."));
				return;
			}
			void onReady(readyClient, handle).then(resolve, reject);
		});
	});

	const acceptsEvents = () => !handle.stopping &&
		(!config.applicationId || client.application?.id === config.applicationId);
	client.on(Events.InteractionCreate, (interaction) => {
		if (acceptsEvents()) track(onInteraction(interaction, handle), handle);
	});
	client.on(Events.GuildCreate, (guild) => {
		if (acceptsEvents()) track(onGuildCreate(guild, handle), handle);
	});
	// discord.js emits GuildUnavailable separately for temporary outages.
	client.on(Events.GuildDelete, guild => {
		if (acceptsEvents() && services.suspendGuild) track(services.suspendGuild(guild.id), handle);
	});
	const membership = services.membership;
	if (membership) {
		client.on(Events.GuildMemberRemove, member => {
			if (acceptsEvents() && member.id !== client.user?.id) {
				track(membership.verify(member.guild.id, member.id), handle);
			}
		});
	}

	client.on(Events.Error, onClientError);

	try {
		// Promise.all observes failures from login and command registration.
		await Promise.all([client.login(config.token), ready]);
		return handle;
	} catch (error) {
		onClientError(error);
		await stopBot(handle).catch(onClientError);
		throw error;
	}
}

// 2. Export: stopBot
export async function stopBot(handle: BotHandle): Promise<void> {
	if (handle.stopPromise === null) {
		// The interaction listener checks this before starting any new work.
		handle.stopping = true;

		// Repeated calls wait for the same shutdown operation.
		handle.stopPromise = (async () => {
			await Promise.allSettled([...handle.pending]);

			try {
				await handle.client.destroy();
			} finally {
				handle.services.pages?.clear();
			}
		})();
	}

	await handle.stopPromise;
}

// 3. Private helper: onReady
async function onReady(client: DiscordClient, handle: BotHandle): Promise<void> {
	if (!client.isReady()) {
		throw new Error("The Discord client is not ready.");
	}

	const definitions = buildCommandDefinitions();
	await registerCommands(client, definitions);
	for (const guild of client.guilds.cache.values()) await onGuildCreate(guild, handle);
	if (handle.services.membership) track(handle.services.membership.reconcile(), handle);

	console.log("Discord bot ready; command registration completed.");
}

// 4. Private helper: onGuildCreate
async function onGuildCreate(guild: Guild, handle: BotHandle): Promise<void> {
	if (guild.available === false) return;
	await handle.services.guilds?.ensureGuild(guild.id, guild.name);
}

// 5. Private helper: onInteraction
async function onInteraction(
	interaction: DiscordInteraction,
	handle: BotHandle,
): Promise<void> {
	if (handle.stopping) return;

	if (interaction.isChatInputCommand()) {
		await handleCommand(interaction, handle.services);
		return;
	}

	if (interaction.isAutocomplete()) {
		await handleAutocomplete(interaction);
		return;
	}
	if (interaction.isButton()) await handleButton(interaction, handle.services);
}

// 6. Private helper: onClientError
function onClientError(error: unknown): void {
	// Do not print raw errors: SDK request details/messages can contain secrets.
	if (error instanceof DiscordAPIError) {
		console.error("Discord API operation failed.", {
			status: error.status,
			code: typeof error.code === "number" ? error.code : "unknown",
		});
		return;
	}

	console.error("Discord client or interaction handler failed.", {
		type: error instanceof Error ? error.constructor.name : typeof error,
	});
}

// Deferred in the UML: isBotInstalled(guildId) and getMemberAccess(guildId, userId).
// Current commands use server-derived IDs and registered-character checks.

// 7. Private helper: track
function track(task: Promise<void>, handle: BotHandle): void {
	handle.pending.add(task);
	void task.then(
		() => { handle.pending.delete(task); },
		(error: unknown) => { handle.pending.delete(task); onClientError(error); },
	);
}
