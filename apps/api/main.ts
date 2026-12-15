import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { createPostgresGameRepository } from "@discordquest/database/repository";
import { apiConfig, ConfigurationError, developmentEnv } from "@discordquest/config";
import { createApi } from "./app";
import { createAccess } from "./auth";

async function bootstrap() {
	const config = process.argv.includes("--dev")
		? apiConfig(developmentEnv(), "development")
		: apiConfig(process.env, "production");
	const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
	pool.on("error", () => console.error("An idle PostgreSQL connection failed."));
	try {
		const db = drizzle(pool);
		const access = createAccess(db, config);
		const app = await createApi(createPostgresGameRepository(db), config.botApiToken, access, config.dashboardIntervalMs);
		await app.listen(3000, "127.0.0.1");
		const scan = () => access.reconcile().catch(() => console.warn("Membership scan deferred."));
		void scan();
		const timer = setInterval(scan, 15 * 60_000);
		timer.unref();
		const stop = () => {
			clearInterval(timer);
			process.off("SIGINT", stop);
			process.off("SIGTERM", stop);
			void app.close().finally(() => pool.end()).catch(() => {
				console.error("API shutdown failed.");
				process.exitCode = 1;
			});
		};
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
	} catch (error) {
		await pool.end();
		throw error;
	}
	console.log("DiscordQuest API listening on http://127.0.0.1:3000");
}

bootstrap().catch((error: unknown) => {
	console.error(error instanceof ConfigurationError ? error.message : "API startup failed.");
	process.exitCode = 1;
});
