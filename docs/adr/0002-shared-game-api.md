# Give one API authority over game state

Both Discord commands and website views can advance an entire guild. The current file repository coordinates writes only within one process, so independently deployed clients could overwrite each other's progress. Keep the bot, API and website in one TypeScript workspace and route both clients through the API, which serializes guild updates and persists them in PostgreSQL.
