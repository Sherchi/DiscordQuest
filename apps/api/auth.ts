import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
	BadRequestException, Controller, ForbiddenException, Get, Header, HttpCode, Inject,
	Param, Post, Query, Req, Res, ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { and, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { z } from "zod";
import { characters, guilds, sessions, users } from "@discordquest/database";
import type { apiConfig } from "@discordquest/config";
import { createMembership } from "./membership";

const duration = 30 * 86400;
const discordId = z.string().regex(/^[1-9]\d{16,19}$/);
const directory = z.array(z.object({
	id: discordId, name: z.string().min(1), owner: z.boolean().optional(),
	permissions: z.string().regex(/^\d+$/).default("0"),
})).max(200);
const nonce = () => randomBytes(32).toString("hex");
const base = "https://discord.com/api/v10";
type Settings = Pick<ReturnType<typeof apiConfig>, "sessionSecret" | "discord">;

export function createAccess<Q extends PgQueryResultHKT>(
	db: PgDatabase<Q>, { discord, sessionSecret }: Settings, send = fetch, now = Date.now,
) {
	const origin = new URL(discord.redirectUri).origin;
	const secure = origin.startsWith("https:");
	const prefix = secure ? "__Host-dq_" : "dq_dev_";
	const hash = (value: string) => createHmac("sha256", sessionSecret).update(value).digest("hex");
	function cookie(req: IncomingMessage, name: string) {
		const key = prefix + name + "=";
		return req.headers.cookie?.split(/;\s*/).find(pair => pair.startsWith(key))?.slice(key.length);
	}
	function set(res: ServerResponse, name: string, value: string, seconds: number) {
		res.appendHeader("Set-Cookie", prefix + name + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
			seconds + (secure ? "; Secure" : ""));
	}

	async function call(path: string, options: RequestInit) {
		try {
			const response = await send(base + path, { ...options, redirect: "error", signal: AbortSignal.timeout(8000) });
			const data: unknown = await response.json();
			return { status: response.status, data };
		} catch {
			throw new ServiceUnavailableException();
		}
	}

	async function currentSession(req: IncomingMessage) {
		const token = cookie(req, "session");
		if (!token) throw new UnauthorizedException();
		const [session] = await db.select().from(sessions).where(and(
			eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date(now())),
		));
		if (!session) throw new UnauthorizedException();
		return session;
	}

	async function user(req: IncomingMessage) {
		return (await currentSession(req)).userId;
	}

	const { member, reconcile, suspend, restore } = createMembership(db, path => call(path, {
		headers: { authorization: "Bot " + discord.botToken },
	}), now);

	return {
		user, member, reconcile, suspend, restore,
		async servers(req: IncomingMessage) {
			const { userId, servers } = await currentSession(req);
			const names = new Map(servers?.map(server => [server.id, server.name]));
			// Include characters created since sign-in and sessions predating guild consent.
			const owned = await db.select({ id: characters.guildId }).from(characters).where(eq(characters.userId, userId));
			const ids = [...new Set([...names.keys(), ...owned.map(row => row.id)])];
			const installed = await db.select({ id: guilds.guildId, name: guilds.guildName }).from(guilds)
				.where(and(inArray(guilds.guildId, ids), isNull(guilds.suspendedAt))).orderBy(guilds.guildId);
			const active = new Set(installed.map(guild => guild.id));
			const invites = (servers ?? []).filter(server => server.canInvite && !active.has(server.id))
				.map(({ id, name }) => ({
					id, name, url: "https://discord.com/oauth2/authorize?" + new URLSearchParams({
						client_id: discord.clientId, scope: "bot applications.commands", permissions: "0",
						guild_id: id, disable_guild_select: "true", integration_type: "0",
					}),
				}));
			const visible = [];
			let unavailable = false;
			for (const guild of installed) {
				try {
					if (await member(guild.id, userId)) visible.push(guild);
				} catch (error) {
					if (!(error instanceof ServiceUnavailableException || error instanceof ForbiddenException)) throw error;
					unavailable = true;
				}
			}
			// A membership check can retire a departed player's old character.
			const heroes = await db.select({ id: characters.guildId, name: characters.name, level: characters.level })
				.from(characters).where(and(eq(characters.userId, userId), inArray(characters.guildId, visible.map(g => g.id))));
			return {
				userId, invites, unavailable, needsConsent: servers === null,
				servers: visible.map(({ id, name }) => ({
					id, name: names.get(id) ?? name, character: heroes.find(hero => hero.id === id) ?? null,
				})),
			};
		},
		async playerGuilds(req: IncomingMessage) {
			const userId = await user(req);
			const rows = await db.select({ id: guilds.guildId, name: guilds.guildName })
				.from(characters).innerJoin(guilds, eq(characters.guildId, guilds.guildId))
				.where(and(eq(characters.userId, userId), isNull(guilds.suspendedAt))).orderBy(guilds.guildId);
			const visible = [];
			for (const row of rows) {
				if (await member(row.id, userId)) visible.push(row);
			}
			return visible;
		},
		async requireMember(req: IncomingMessage, guildId: string) {
			const userId = await user(req);
			if (!await member(guildId, userId)) throw new ForbiddenException();
			return userId;
		},
		start(res: ServerResponse) {
			const state = nonce();
			set(res, "state", hash(state), 600);
			return "https://discord.com/oauth2/authorize?" + new URLSearchParams({
				client_id: discord.clientId, redirect_uri: discord.redirectUri,
				response_type: "code", scope: "identify guilds", state,
			});
		},
		async finish(req: IncomingMessage, res: ServerResponse, query: unknown) {
			set(res, "state", "", 0);
			const input = z.object({ state: z.string().length(64), code: z.string().min(1).max(512) }).safeParse(query);
			if (!input.success || cookie(req, "state") !== hash(input.data.state)) throw new BadRequestException();
			const grant = await call("/oauth2/token", {
				method: "POST", body: new URLSearchParams({
					client_id: discord.clientId, client_secret: discord.clientSecret, grant_type: "authorization_code",
					code: input.data.code, redirect_uri: discord.redirectUri,
				}),
			});
			const access = z.object({ access_token: z.string().min(1) }).safeParse(grant.data);
			if (grant.status !== 200 || !access.success) throw new UnauthorizedException();
			const profile = await call("/users/@me", { headers: { authorization: "Bearer " + access.data.access_token } });
			const identity = z.object({ id: discordId }).safeParse(profile.data);
			if (profile.status !== 200 || !identity.success) throw new UnauthorizedException();
			const userId = identity.data.id;
			const response = await call("/users/@me/guilds?limit=200", {
				headers: { authorization: "Bearer " + access.data.access_token },
			});
			const list = directory.safeParse(response.data);
			if (response.status !== 200 || !list.success) throw new ServiceUnavailableException();
			// Only keep discovery fields. Discord rechecks install permissions on invitation.
			const servers = list.data.map(({ id, name, owner, permissions }) => ({
				id, name, canInvite: owner === true || (BigInt(permissions) & 0x28n) !== 0n,
			}));
			const token = nonce();
			const old = cookie(req, "session");
			await db.transaction(async tx => {
				await tx.insert(users).values({ userId }).onConflictDoNothing();
				await tx.delete(sessions).where(lte(sessions.expiresAt, new Date(now())));
				if (old) await tx.delete(sessions).where(eq(sessions.tokenHash, hash(old)));
				await tx.insert(sessions).values({
					userId, servers, tokenHash: hash(token), expiresAt: new Date(now() + duration * 1000),
				});
			});
			set(res, "session", token, duration);
		},
		async logout(req: IncomingMessage, res: ServerResponse) {
			if (req.headers.origin !== origin) throw new ForbiddenException();
			const token = cookie(req, "session");
			if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
			set(res, "session", "", 0);
		},
	};
}

export type Access = ReturnType<typeof createAccess>;

@Controller("api")
export class AuthController {
	constructor(@Inject("ACCESS") private readonly access: Access) {}

	@Get("auth/discord")
	login(@Res() res: ServerResponse) {
		res.writeHead(302, { Location: this.access.start(res), "Cache-Control": "no-store" }).end();
	}

	@Get("auth/discord/callback")
	async callback(@Req() req: IncomingMessage, @Res() res: ServerResponse, @Query() query: unknown) {
		await this.access.finish(req, res, query);
		res.writeHead(303, { Location: "/", "Cache-Control": "no-store" }).end();
	}

	@Post("auth/logout")
	@HttpCode(204)
	logout(@Req() req: IncomingMessage, @Res({ passthrough: true }) res: ServerResponse) {
		return this.access.logout(req, res);
	}

	@Get("me")
	@Header("Cache-Control", "no-store")
	async me(@Req() req: IncomingMessage) {
		return { userId: await this.access.user(req) };
	}

	@Get("guilds/:guildId/access")
	@Header("Cache-Control", "no-store")
	async accessCheck(@Req() req: IncomingMessage, @Param("guildId") guildId: string) {
		await this.access.requireMember(req, guildId);
		return { guildId };
	}

	@Get("me/guilds")
	@Header("Cache-Control", "no-store")
	guilds(@Req() req: IncomingMessage) {
		return this.access.playerGuilds(req);
	}

	@Get("me/servers")
	@Header("Cache-Control", "no-store")
	servers(@Req() req: IncomingMessage) {
		return this.access.servers(req);
	}
}
