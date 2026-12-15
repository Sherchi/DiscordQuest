import { and, eq, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import { GameError } from "@discordquest/game/Error";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
	assertCurrentGuildRecords, assertId, type GameRepository, type GuildRecords,
} from "@discordquest/game/storage/GameRepository";
import { characters, guilds, users } from "./schema";

async function lockGuild<Q extends PgQueryResultHKT>(tx: PgDatabase<Q>, guildId: string) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${guildId}, 0))`);
	const [row] = await tx.select({ paused: guilds.suspendedAt }).from(guilds).where(eq(guilds.guildId, guildId));
	return row?.paused;
}

export function createPostgresGameRepository<Q extends PgQueryResultHKT>(db: PgDatabase<Q>): GameRepository {
	return {
		async withGuildTransaction(guildId, action) {
			assertId(guildId);
			return db.transaction(async tx => {
				// Lock before the first read, even when the guild has no row yet.
				// READ COMMITTED lets a waiter see the previous owner's commit.
				if (await lockGuild(tx, guildId)) throw new GameError("FORBIDDEN", "Guild suspended.");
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

const retentionMs = 30 * 86400_000;

export function createGuildRetention<Q extends PgQueryResultHKT>(db: PgDatabase<Q>, now = Date.now) {
	async function suspend(guildId: string) {
		await db.transaction(async tx => {
			await lockGuild(tx, guildId);
			await tx.update(guilds).set({ suspendedAt: new Date(now()) })
				.where(and(eq(guilds.guildId, guildId), isNull(guilds.suspendedAt)));
		});
	}

	async function restore(guildId: string, eligible: (userId: string, birth: number) => Promise<boolean>) {
		const [row] = await db.select({ paused: guilds.suspendedAt }).from(guilds).where(eq(guilds.guildId, guildId));
		if (!row?.paused) return;
		const start = row.paused.getTime();
		const returned = now();
		const expired = returned - start >= retentionMs;
		const departed: string[] = [];
		if (!expired) {
			// Suspended guilds are immutable. Check members outside the transaction.
			const members = await db.select({ id: characters.userId, birth: sql<number>`(${characters.character}->>'birthstamp')::bigint`.mapWith(Number) })
				.from(characters).where(eq(characters.guildId, guildId));
			for (const member of members) {
				if (!await eligible(member.id, member.birth)) departed.push(member.id);
			}
		}
		await db.transaction(async tx => {
			if ((await lockGuild(tx, guildId))?.getTime() !== start) return;
			if (expired) {
				await tx.delete(guilds).where(eq(guilds.guildId, guildId));
				return;
			}
			const records = await readSnapshot(tx, guildId);
			if (!records) return;
			for (const id of departed) delete records.characters[id];
			records.guild.guildMemberCount = Object.keys(records.characters).length;
			// Move the simulation cursor by the pause only. Earlier idle time still counts.
			const cursor = records.guild.lastSimulatedAtMs + Math.max(0, returned - Math.max(start, records.guild.lastSimulatedAtMs));
			records.guild.lastSimulatedAtMs = cursor;
			for (const member of Object.values(records.characters)) {
				member.lastSimulatedAtMs = cursor;
				member.character.stamp = cursor;
				member.character.date = new Date(cursor).toString();
			}
			assertCurrentGuildRecords(records, guildId);
			await writeSnapshot(tx, records);
			await tx.update(guilds).set({ suspendedAt: null }).where(eq(guilds.guildId, guildId));
		});
	}

	async function purge() {
		const rows = await db.select({ id: guilds.guildId, paused: guilds.suspendedAt })
			.from(guilds).where(isNotNull(guilds.suspendedAt));
		for (const { id, paused } of rows) {
			if (!paused || now() - paused.getTime() < retentionMs) continue;
			await db.transaction(async tx => {
				if ((await lockGuild(tx, id))?.getTime() === paused.getTime()) {
					await tx.delete(guilds).where(eq(guilds.guildId, id));
				}
			});
		}
	}
	return { suspend, restore, purge };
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
