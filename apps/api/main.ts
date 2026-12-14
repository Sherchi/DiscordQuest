import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { apiConfig, ConfigurationError, developmentEnv } from "@discordquest/config";

@Controller("health")
class HealthController {
	@Get()
	check() {
		return { status: "ok" };
	}
}

@Module({
	controllers: [HealthController],
	providers: [{
		provide: "API_CONFIG",
		useFactory: () => process.argv.includes("--dev")
			? apiConfig(developmentEnv(), "development")
			: apiConfig(process.env, "production"),
	}],
})
class AppModule {}

async function bootstrap() {
	const app = await NestFactory.create(AppModule, { abortOnError: false, logger: false });
	app.setGlobalPrefix("api");
	await app.listen(3000, "127.0.0.1");
	console.log("DiscordQuest API listening on http://127.0.0.1:3000");
}

bootstrap().catch((error: unknown) => {
	console.error(error instanceof ConfigurationError ? error.message : "API startup failed.");
	process.exitCode = 1;
});
