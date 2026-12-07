import { resolve } from "node:path";

export type Environment = Record<string, string | undefined>;

export interface BotConfig {
  token: string;
}

export interface AppConfig {
  bot: BotConfig;
  savesDirectory: string;
}

// 1. Export: loadConfig
export function loadConfig(env: Environment): AppConfig {
  return {
    bot: { token: requiredString(env, "DISCORD_TOKEN") },
    savesDirectory: resolve(env.DISCORDQUEST_SAVE_DIR?.trim() || "saves/discord"),
  };
}

// 2. Private helper: requiredString
function requiredString(env: Environment, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`Set ${key} in your local .env file first.`);
  return value;
}

// 3. Deferred in the UML: positiveInteger, when scheduler settings are added.
// 4. Deferred in the UML: optionalWebConfig, when the dashboard is added.
