import {
  Client,
  DiscordAPIError,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  type Interaction,
} from "discord.js";
import type { BotConfig } from "../config";
import type { CharacterServiceApi } from "../game/CharacterService";
import type { GuildServiceApi } from "../game/GuildService";
import type { GuildAccessProvider, GuildActor } from "../game/GuildState";
import {
  buildCommandDefinitions,
  registerCommands,
  handleCommand,
  handleAutocomplete,
} from "./Commands";

// Names used in the UML, mapped to discord.js types.
type DiscordClient = Client;
type DiscordInteraction = Interaction;

export interface BotServices {
  characters: CharacterServiceApi;
  guilds: GuildServiceApi;
}

export interface BotHandle extends GuildAccessProvider {
  client: DiscordClient;
  services: BotServices;
  pending: Set<Promise<void>>;
  stopping: boolean;
  stopPromise: Promise<void> | null;
}

// Lets onInteraction keep its UML signature with only one argument.
// Each Discord client has its own services and shutdown state.
const handles = new WeakMap<DiscordClient, BotHandle>();

// 1. Export: startBot
export async function startBot(
  config: BotConfig,
  services: BotServices,
): Promise<BotHandle> {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    allowedMentions: { parse: [] },
  });

  const handle: BotHandle = {
    client,
    services,
    pending: new Set<Promise<void>>(),
    stopping: false,
    stopPromise: null,
    isBotInstalled,
    getMemberAccess,
  };

  handles.set(client, handle);

  // Resolve after both ClientReady and onReady's command registration.
  // Register this listener before logging in so the event cannot be missed.
  const ready = new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, (readyClient) => {
      void onReady(readyClient).then(resolve, reject);
    });
  });

  client.on(Events.InteractionCreate, (interaction) => {
    if (handle.stopping) return;

    const task = onInteraction(interaction);
    handle.pending.add(task);

    // Handle success and failure without leaving a rejected promise behind.
    void task.then(
      () => {
        handle.pending.delete(task);
      },
      (error: unknown) => {
        handle.pending.delete(task);
        onClientError(error);
      },
    );
  });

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
        handles.delete(handle.client);
      }
    })();
  }

  await handle.stopPromise;
}

// 3. Private helper: onReady
async function onReady(client: DiscordClient): Promise<void> {
  if (!client.isReady()) {
    throw new Error("The Discord client is not ready.");
  }

  const definitions = buildCommandDefinitions();
  await registerCommands(client, definitions);

  console.log("Discord bot ready; command registration completed.");
}

// 4. Private helper: onInteraction
async function onInteraction(
  interaction: DiscordInteraction,
): Promise<void> {
  const handle = handles.get(interaction.client);
  if (!handle || handle.stopping) return;

  if (interaction.isChatInputCommand()) {
    await handleCommand(interaction, handle.services);
    return;
  }

  if (interaction.isAutocomplete()) {
    await handleAutocomplete(interaction);
  }
}

// 5. Private helper: onClientError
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

// 6. Returned API: handle.isBotInstalled(guildId)
// `this` is a TypeScript annotation; callers pass only guildId.
function isBotInstalled(this: BotHandle, guildId: string): boolean {
  // The connected client's guild cache records the bot's installed servers.
  return !this.stopping && this.client.guilds.cache.has(guildId);
}

// 7. Returned API: handle.getMemberAccess(guildId, userId)
async function getMemberAccess(
  this: BotHandle,
  guildId: string,
  userId: string,
): Promise<GuildActor | null> {
  if (!this.isBotInstalled(guildId)) return null;

  const guild = this.client.guilds.cache.get(guildId);
  if (!guild || !guild.available) return null;

  try {
    // Force a current membership lookup and refresh role permissions.
    const [member] = await Promise.all([
      guild.members.fetch({ user: userId, force: true }),
      guild.roles.fetch(),
    ]);

    if (!this.isBotInstalled(guildId)) return null;

    return {
      guildId,
      userId: member.id,
    };
  } catch (error) {
    if (
      error instanceof DiscordAPIError &&
      (error.code === RESTJSONErrorCodes.UnknownMember ||
        error.code === RESTJSONErrorCodes.UnknownGuild 
      )
    ) {
      return null;
    }

    // An outage or unexpected failure is not proof of missing membership.
    onClientError(error);
    throw error;
  }
}
