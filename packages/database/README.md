# Guild transactions

Create the repository with `createPostgresGameRepository(drizzle(pool))` from `@discordquest/database/repository` and pass it to `createProgressionService`. Use a PostgreSQL connection pool so each concurrent transaction can reserve its own connection. The caller owns the pool and closes it on shutdown.

## Consistency

All writers of guild simulation state must use `withGuildTransaction`. Each transaction acquires a PostgreSQL advisory lock keyed by the guild ID before loading the snapshot. This also serializes concurrent attempts to initialize a guild that has no database row yet. At read committed isolation, the next caller sees the previous commit before calculating elapsed time.

The callback stages a validated copy of the snapshot. After the callback succeeds, the repository writes the guild, removes omitted characters from that guild and saves the remaining characters in batches. Member count comes from character rows. Lifetime contribution stays on the guild. Any failure aborts the transaction. Keep Discord and HTTP calls outside this callback to avoid holding the lock during network requests.

This adapter starts with an empty character list for new guilds. It never reads or writes JSON save files. The development bot and `npm run bot:api` use this adapter through NestJS. The existing `npm run bot` command retains its file repository.

## Tests

Run `npm test` from the project root for the default in-memory tests.

For multi-connection tests, set `TEST_DATABASE_URL` in the shell to a local PostgreSQL development database ending in `_dev`. The role needs permission to create databases. Run `node --import tsx --test tests/GuildTransactions.test.ts`. The suite creates a randomly named temporary database, migrates it, runs the checks and drops that temporary database during cleanup. Clear the variable to return to in-memory testing.
