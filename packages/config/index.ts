import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

export type Environment = Record<string, string | undefined>;
export class ConfigurationError extends Error {}

// Both npm workspace scripts and root scripts use the same development file.
export function developmentEnv(): Environment {
	const file = resolve(__dirname, "../../.env.development");
	const settings = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
	return { ...settings, ...process.env };
}

function setting(env: Environment, key: string, dev: boolean) {
	const name = dev ? "DEV_" + key : key;
	const value = env[name]?.trim();
	if (!value) throw new ConfigurationError(`Set ${name} before starting.`);
	if (dev && value === env[key]?.trim()) {
		throw new ConfigurationError(`${name} must differ from ${key}.`);
	}
	return value;
}

function clientId(env: Environment, dev: boolean) {
	const id = setting(env, "DISCORD_CLIENT_ID", dev);
	if (!/^[1-9]\d{16,19}$/.test(id)) throw new ConfigurationError("Invalid Discord application ID.");
	return id;
}

export function developmentBot(env: Environment) {
	return {
		token: setting(env, "DISCORD_TOKEN", true),
		applicationId: clientId(env, true),
	};
}

export function databaseConnectionUrl(env: Environment, mode: "development" | "production") {
	const dev = mode === "development";
	const databaseUrl = setting(env, "DATABASE_URL", dev);
	const db = URL.parse(databaseUrl);
	if (!db || !["postgres:", "postgresql:"].includes(db.protocol) || !db.hostname ||
		!/^\/[\w-]+$/.test(db.pathname) || db.hash ||
		(dev && (!["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
			!db.pathname.endsWith("_dev") || db.search)) ||
		(!dev && db.pathname.endsWith("_dev"))) {
		throw new ConfigurationError(dev
			? "DEV_DATABASE_URL must reference a local PostgreSQL database ending in _dev without query parameters."
			: "Invalid production DATABASE_URL.");
	}
	return databaseUrl;
}

export function apiConfig(env: Environment, mode: "development" | "production") {
	const dev = mode === "development";
	const databaseUrl = databaseConnectionUrl(env, mode);
	const sessionSecret = setting(env, "SESSION_SECRET", dev);
	if (sessionSecret.length < 32) throw new ConfigurationError("Session secret must contain at least 32 characters.");
	const botApiToken = setting(env, "BOT_API_TOKEN", dev);
	const clientSecret = setting(env, "DISCORD_CLIENT_SECRET", dev);
	if (!/^[a-f0-9]{64}$/i.test(botApiToken) || botApiToken === sessionSecret ||
		botApiToken === clientSecret || botApiToken === env[dev ? "DEV_DISCORD_TOKEN" : "DISCORD_TOKEN"]?.trim()) {
		throw new ConfigurationError("Use a separate 64-character hexadecimal bot API token.");
	}
	const redirectUri = setting(env, "DISCORD_REDIRECT_URI", dev);
	const callback = URL.parse(redirectUri);
	if (!callback || callback.pathname !== "/api/auth/discord/callback" || callback.search || callback.hash ||
		callback.username || callback.password ||
		(dev ? callback.origin !== "http://localhost:5173" : callback.protocol !== "https:")) {
		throw new ConfigurationError("Invalid Discord redirect URI for this environment.");
	}
	return {
		databaseUrl, sessionSecret, botApiToken,
		discord: {
			clientId: clientId(env, dev),
			clientSecret,
			redirectUri,
		},
	};
}
