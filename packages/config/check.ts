import { apiConfig, botApiToken, ConfigurationError, developmentBot, developmentEnv } from "./index";

try {
	const env = developmentEnv();
	const app = process.argv[2];
	if (!app || app === "bot") {
		developmentBot(env);
		botApiToken(env, "development");
	}
	if (!app || app === "api") apiConfig(env, "development");
} catch (error) {
	console.error(error instanceof ConfigurationError ? error.message : "Unable to read .env.development.");
	process.exitCode = 1;
}
