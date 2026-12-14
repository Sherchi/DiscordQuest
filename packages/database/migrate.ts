import { join } from "node:path";
import { ConfigurationError, databaseConnectionUrl, developmentEnv } from "@discordquest/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

async function main() {
	const connectionString = databaseConnectionUrl(developmentEnv(), "development");
	const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
	try {
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: join(__dirname, "migrations") });
		console.log("Development database migrations are up to date.");
	} finally {
		await client.end();
	}
}

main().catch((error: unknown) => {
	console.error(error instanceof ConfigurationError ? error.message :
		"Migration failed. Check the local PostgreSQL service, DEV_DATABASE_URL and database permissions.");
	process.exitCode = 1;
});
