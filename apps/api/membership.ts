import { BadRequestException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { z } from "zod";
import { characters, guilds } from "@discordquest/database";
import { createGuildRetention, createPostgresGameRepository } from "@discordquest/database/repository";

const id = /^[1-9]\d{16,19}$/;
const unknownMember = z.object({ code: z.literal(10007) });
const present = z.object({ user: z.object({ id: z.string() }), joined_at: z.iso.datetime({ offset: true }).nullish() });

export function createMembership<Q extends PgQueryResultHKT>(
	db: PgDatabase<Q>, lookup: (path: string) => Promise<{ status: number; data: unknown }>,
	now = Date.now,
) {
	const repository = createPostgresGameRepository(db);
	const retention = createGuildRetention(db, now);
	const candidates = () => db.select({
		guildId: characters.guildId, userId: characters.userId,
		birth: sql<number>`(${characters.character}->>'birthstamp')::bigint`.mapWith(Number),
	}).from(characters).innerJoin(guilds, eq(characters.guildId, guilds.guildId));

	async function statusOf(guildId: string, userId: string, birth?: number) {
		const { status, data } = await lookup("/guilds/" + guildId + "/members/" + userId);
		const absent = status === 404 && unknownMember.safeParse(data).success;
		if (!absent) {
			const result = present.safeParse(data);
			if (status !== 200 || !result.success || result.data.user.id !== userId) {
				throw new ServiceUnavailableException();
			}
			// A later join time catches leave-and-return while the gateway was offline.
			const joined = result.data.joined_at && Date.parse(result.data.joined_at);
			if (!joined || birth === undefined || joined <= birth || joined > Date.now()) return "current";
			return "rejoined";
		}
		return "absent";
	}

	async function verify(guildId: string, userId: string, birth?: number) {
		const state = await statusOf(guildId, userId, birth);
		if (state === "current") return true;
		if (birth !== undefined) {
			// Never hold a guild lock during Discord I/O. A delayed check must not
			// remove a replacement character created after the lookup began.
			await repository.withGuildTransaction(guildId, async tx => {
				const snapshot = await tx.loadSnapshot();
				if (!snapshot || snapshot.characters[userId]?.character.birthstamp !== birth) return;
				delete snapshot.characters[userId];
				snapshot.guild.guildMemberCount = Object.keys(snapshot.characters).length;
				await tx.saveSnapshot(snapshot);
			});
		}
		return state === "rejoined";
	}

	async function member(guildId: string, userId: string) {
		if (!id.test(guildId) || !id.test(userId)) throw new BadRequestException();
		const [guild] = await db.select({ paused: guilds.suspendedAt }).from(guilds).where(eq(guilds.guildId, guildId));
		if (!guild || guild.paused) throw new ForbiddenException();
		const [row] = await candidates().where(and(
			eq(characters.guildId, guildId), eq(characters.userId, userId), isNull(guilds.suspendedAt),
		));
		return verify(guildId, userId, row?.birth);
	}

	let running: Promise<void> | undefined;
	async function scan() {
		await retention.purge();
		const rows = await candidates().where(isNull(guilds.suspendedAt));
		let failed = 0;
		for (const { guildId, userId, birth } of rows) {
			try { await verify(guildId, userId, birth); }
			catch { failed++; }
		}
		if (failed) console.warn("Membership checks deferred:", failed);
	}
	function reconcile() {
		running ??= scan().finally(() => { running = undefined; });
		return running;
	}
	return {
		member, reconcile, suspend: retention.suspend,
		restore: (guildId: string) => retention.restore(guildId, async (userId, birth) =>
			await statusOf(guildId, userId, birth) === "current"),
	};
}
