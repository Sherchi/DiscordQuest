import { and, eq, notInArray, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
	assertCurrentGuildRecords, assertId, type GameRepository, type GuildRecords,
} from "@discordquest/game/storage/GameRepository";
import { characters, guilds, users } from "./schema";

export function createPostgresGameRepository<Q extends PgQueryResultHKT>(db: PgDatabase<Q>): GameRepository {
	return {
		async withGuildTransaction(guildId, action) {
			assertId(guildId);
			return db.transaction(async tx => {
				// Lock before the first read, even when the guild has no row yet.
				// READ COMMITTED lets a waiter see the previous owner's commit.
				await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${guildId}, 0))`);
				let staged: GuildRecords | undefined;
				const result = await action({
					loadSnapshot: () => readSnapshot(tx, guildId),
					// PostgreSQL starts fresh and never imports legacy save files.
					loadCharacterFiles: async () => ({}),
					async saveSnapshot(records) {
						assertCurrentGuildRecords(records, guildId);
						staged = structuredClone(records);
					},
				});
				if (staged) await writeSnapshot(tx, staged);
				return result;
			}, { isolationLevel: "read committed" });
		},
	};
}

async function readSnapshot<Q extends PgQueryResultHKT>(tx: PgDatabase<Q>, guildId: string): Promise<GuildRecords | null> {
	const [row] = await tx.select().from(guilds).where(eq(guilds.guildId, guildId));
	if (!row) return null;
	const members = await tx.select().from(characters)
		.where(eq(characters.guildId, guildId)).orderBy(characters.userId);
	const records: GuildRecords = {
		schemaVersion: 2,
		guild: {
			...row.progress, schemaVersion: 2, guildId, guildName: row.guildName,
			guildLevel: row.guildLevel, totalContributionEarned: row.totalContributionEarned,
			lastSimulatedAtMs: row.lastSimulatedAtMs, guildMemberCount: members.length,
		},
		characters: Object.fromEntries(members.map(member => [member.userId, {
			schemaVersion: 1, guildId, userId: member.userId, character: member.character,
			lastSimulatedAtMs: member.lastSimulatedAtMs, guildContributionTotal: member.guildContributionTotal,
		}])),
	};
	assertCurrentGuildRecords(records, guildId);
	return records;
}

async function writeSnapshot<Q extends PgQueryResultHKT>(tx: PgDatabase<Q>, records: GuildRecords) {
	const {
		guildId, guildName, guildLevel, totalContributionEarned, lastSimulatedAtMs,
		completedQuestCount, activeQuest, upgrades, activeProject, questCarry, upgradeCarry,
	} = records.guild;
	const values = {
		guildName, guildLevel, totalContributionEarned, lastSimulatedAtMs,
		progress: { completedQuestCount, activeQuest, upgrades, activeProject, questCarry, upgradeCarry },
	};
	await tx.insert(guilds).values({ guildId, ...values })
		.onConflictDoUpdate({ target: guilds.guildId, set: values });

	const ids = Object.keys(records.characters).sort();
	await tx.delete(characters).where(and(
		eq(characters.guildId, guildId),
		ids.length ? notInArray(characters.userId, ids) : undefined,
	));
	// Insert shared user IDs in consistent order across independent guilds.
	for (let offset = 0; offset < ids.length; offset += 500) {
		const batch = ids.slice(offset, offset + 500);
		await tx.insert(users).values(batch.map(userId => ({ userId }))).onConflictDoNothing();
		await tx.insert(characters).values(batch.map(userId => {
			const member = records.characters[userId]!;
			return {
				guildId, userId, character: member.character,
				lastSimulatedAtMs: member.lastSimulatedAtMs, guildContributionTotal: member.guildContributionTotal,
			};
		})).onConflictDoUpdate({
			target: [characters.guildId, characters.userId],
			set: {
				character: sql`excluded.character`,
				lastSimulatedAtMs: sql`excluded.last_simulated_at_ms`,
				guildContributionTotal: sql`excluded.guild_contribution_total`,
			},
		});
	}
}
