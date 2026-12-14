import { resolve } from "node:path";
import type { Environment } from "@discordquest/config";

export interface BotConfig {
	token: string;
	applicationId?: string;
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
