import assert from "node:assert/strict";
import { test } from "node:test";
import { apiConfig, ConfigurationError, developmentBot } from "@discordquest/config";

const dev = {
	DEV_BOT_API_TOKEN: "a".repeat(64),
	DEV_DISCORD_TOKEN: "mock-bot",
	DEV_DISCORD_CLIENT_ID: "123456789012345678",
	DEV_DISCORD_CLIENT_SECRET: "mock-client",
	DEV_SESSION_SECRET: "x".repeat(32),
	DEV_DATABASE_URL: "postgresql://localhost/quest_dev",
	DEV_DISCORD_REDIRECT_URI: "http://localhost:5173/api/auth/discord/callback",
};
const prod = {
	BOT_API_TOKEN: "b".repeat(64),
	DISCORD_TOKEN: "mock-live-bot",
	DISCORD_CLIENT_ID: "987654321012345678",
	DISCORD_CLIENT_SECRET: "mock-live-client",
	SESSION_SECRET: "y".repeat(32),
	DATABASE_URL: "postgresql://db/quest",
	DISCORD_REDIRECT_URI: "https://example.org/api/auth/discord/callback",
};

test("apps select their own settings and never fall back to the other environment", () => {
	const both = { ...prod, ...dev };
	assert.equal(apiConfig(both, "development").botApiToken, dev.DEV_BOT_API_TOKEN);
	assert.equal(apiConfig(both, "development").dashboardIntervalMs, 2000);
	assert.equal(apiConfig({ ...both, DEV_DASHBOARD_INTERVAL_MS: "500" }, "development").dashboardIntervalMs, 500);
	assert.throws(() => apiConfig({ ...both, DASHBOARD_INTERVAL_MS: "0" }, "production"), ConfigurationError);
	assert.equal(apiConfig(both, "production").botApiToken, prod.BOT_API_TOKEN);
	assert.throws(() => apiConfig({ ...dev, DEV_BOT_API_TOKEN: dev.DEV_SESSION_SECRET }, "development"), ConfigurationError);
	assert.throws(() => apiConfig({ ...dev, DEV_BOT_API_TOKEN: "short" }, "development"), ConfigurationError);
	assert.equal(apiConfig(both, "production").databaseUrl, prod.DATABASE_URL);
	assert.equal(apiConfig(both, "development").discord.clientId, dev.DEV_DISCORD_CLIENT_ID);
	assert.deepEqual(developmentBot(both), { token: dev.DEV_DISCORD_TOKEN, applicationId: dev.DEV_DISCORD_CLIENT_ID });
	assert.throws(() => developmentBot(prod), /DEV_DISCORD_TOKEN/);
	assert.throws(() => apiConfig(dev, "production"), /DATABASE_URL/);
	for (const key of Object.keys(dev)) {
		assert.throws(() => apiConfig({ ...both, [key]: " " }, "development"), new RegExp(key));
	}
});

test("development rejects shared credentials when production values are present", () => {
	for (const [key, value] of Object.entries(dev)) {
		const env = { ...dev, [key.slice(4)]: value };
		assert.throws(() => key === "DEV_DISCORD_TOKEN" ? developmentBot(env) : apiConfig(env, "development"), /must differ/);
	}
});

test("unsafe database targets are rejected without printing the connection string", () => {
	for (const target of ["db/quest_dev", "localhost/quest", "localhost/quest_dev?host=db", "localhost/quest_dev?dbname=quest"]) {
		const env = { ...dev, DEV_DATABASE_URL: "postgres://user:mock-password@" + target };
		assert.throws(() => apiConfig(env, "development"), (e: unknown) =>
			e instanceof ConfigurationError && !e.message.includes("mock-password"));
	}
	assert.throws(() => apiConfig({ ...prod, DATABASE_URL: dev.DEV_DATABASE_URL }, "production"), ConfigurationError);
});

test("invalid application IDs, callbacks and short session secrets fail validation", () => {
	assert.throws(() => developmentBot({ ...dev, DEV_DISCORD_CLIENT_ID: "invalid" }), ConfigurationError);
	assert.throws(() => apiConfig({ ...dev, DEV_SESSION_SECRET: "short" }, "development"), ConfigurationError);
	assert.throws(() => apiConfig({ ...dev, DEV_DISCORD_REDIRECT_URI: prod.DISCORD_REDIRECT_URI }, "development"), ConfigurationError);
	assert.throws(() => apiConfig({ ...prod, DISCORD_REDIRECT_URI: dev.DEV_DISCORD_REDIRECT_URI }, "production"), ConfigurationError);
});
