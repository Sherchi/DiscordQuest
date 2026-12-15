import "reflect-metadata";
import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Header, Req } from "@nestjs/common";
import type { ProgressionServiceApi } from "@discordquest/game/ProgressionService";
import { guildContributionRate } from "@discordquest/game/GuildProgression";
import {
	BadRequestException, Body, Controller, type ExecutionContext, ForbiddenException,
	type ArgumentsHost, Catch, Get, Inject, Injectable, Module, Param, Post, Put, UnauthorizedException, UseFilters, UseGuards,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { z } from "zod";
import { AuthController, type Access } from "./auth";
import type { GameRepository } from "@discordquest/game/storage/GameRepository";
import { createProgressionService } from "@discordquest/game/ProgressionService";
import { createGuildService, type GuildServiceApi } from "@discordquest/game/GuildService";
import { createCharacterService, type CharacterServiceApi } from "@discordquest/game/CharacterService";
import { listClasses, listRaces } from "@discordquest/game/GameData";
import { GUILD_UPGRADES } from "@discordquest/game/GuildUpgradeData";
import { GameError, type GameErrorCode } from "@discordquest/game/Error";

@Controller("api/health")
class HealthController {
	@Get()
	check() {
		return { status: "ok" };
	}
}

@Injectable()
class BotGuard {
	constructor(@Inject("BOT_API_TOKEN") private readonly token: string) {}

	canActivate(context: ExecutionContext) {
		const { headers } = context.switchToHttp().getRequest<IncomingMessage>();
		const supplied = Buffer.from(headers.authorization ?? "");
		const expected = Buffer.from("Bearer " + this.token);
		if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
			throw new UnauthorizedException();
		}
		if (headers.origin !== undefined || headers["sec-fetch-site"] !== undefined) {
			throw new ForbiddenException();
		}
		return true;
	}
}

const id = z.string().regex(/^[1-9]\d{16,19}$/);
const guildParams = z.strictObject({ guildId: id });
const playerParams = guildParams.extend({ userId: id });
const characterInput = z.strictObject({
	name: z.string().trim().min(1).max(80),
	race: z.enum(listRaces()),
	class: z.enum(listClasses()),
});
const guildInput = z.strictObject({ serverName: z.string().trim().min(1).max(100) });
const upgradeInput = z.strictObject({ upgradeId: z.enum(GUILD_UPGRADES.map(upgrade => upgrade.id)) });

function validate<T>(schema: z.ZodType<T>, input: unknown) {
	const result = schema.safeParse(input);
	if (!result.success) throw new BadRequestException({ code: "INVALID_OPTION" });
	return result.data;
}

const status: Record<GameErrorCode, number> = {
	INVALID_OPTION: 400, FORBIDDEN: 403, CHARACTER_EXISTS: 409, UPGRADE_LOCKED: 409,
	INSUFFICIENT_CONTRIBUTION: 409, UPDATING: 503, CORRUPT_SAVE: 500,
};

@Catch(GameError)
class GameErrorFilter {
	catch(error: GameError, host: ArgumentsHost) {
		const response = host.switchToHttp().getResponse<ServerResponse>();
		response.writeHead(status[error.code], { "Content-Type": "application/json" });
		response.end(JSON.stringify({ code: error.code }));
	}
}

@Controller("internal/bot/guilds/:guildId")
@UseGuards(BotGuard)
@UseFilters(GameErrorFilter)
class BotController {
	constructor(
		@Inject("ACCESS") private readonly access: Access | null,
		@Inject("GUILDS") private readonly guilds: GuildServiceApi,
		@Inject("CHARACTERS") private readonly characters: CharacterServiceApi,
	) {}

	private async currentPlayer(params: unknown) {
		const player = validate(playerParams, params);
		if (this.access && !await this.access.member(player.guildId, player.userId)) throw new ForbiddenException();
		return player;
	}

	@Put()
	async ensureGuild(@Param() params: unknown, @Body() body: unknown) {
		const { guildId } = validate(guildParams, params);
		const { serverName } = validate(guildInput, body);
		await this.access?.restore(guildId);
		return this.guilds.ensureGuild(guildId, serverName);
	}

	@Post("suspend")
	async suspend(@Param() params: unknown) {
		if (!this.access) throw new ForbiddenException();
		await this.access.suspend(validate(guildParams, params).guildId);
		return { suspended: true };
	}

	@Post("characters/:userId")
	async createCharacter(@Param() params: unknown, @Body() body: unknown) {
		const player = await this.currentPlayer(params);
		const character = await this.characters.createPlayerCharacter({ ...player, ...validate(characterInput, body) });
		return { character };
	}

	@Get("characters/:userId")
	async getCharacter(@Param() params: unknown) {
		return { character: await this.characters.getPlayerCharacter(await this.currentPlayer(params)) };
	}

	@Get()
	getGuild(@Param() params: unknown) {
		return this.guilds.getGuild(validate(guildParams, params).guildId);
	}

	@Get("leaderboard")
	getLeaderboard(@Param() params: unknown) {
		return this.guilds.getLeaderboard(validate(guildParams, params).guildId);
	}

	@Post("characters/:userId/upgrades")
	async startUpgrade(@Param() params: unknown, @Body() body: unknown) {
		return this.guilds.startUpgrade(await this.currentPlayer(params), validate(upgradeInput, body).upgradeId);
	}
}

@Controller("internal/bot/membership")
@UseGuards(BotGuard)
class MembershipController {
	constructor(@Inject("ACCESS") private readonly access: Access) {}

	@Post(":guildId/:userId")
	async verify(@Param() params: unknown) {
		const { guildId, userId } = validate(playerParams, params);
		return { member: await this.access.member(guildId, userId) };
	}

	@Post("reconcile")
	reconcile() {
		void this.access.reconcile().catch(() => console.warn("Membership scan deferred."));
		return { scheduled: true };
	}
}

@Controller("api/guilds")
@UseFilters(GameErrorFilter)
class DashboardController {
	constructor(
		@Inject("ACCESS") private readonly access: Access,
		@Inject("PROGRESSION") private readonly progression: ProgressionServiceApi,
	) {}

	@Get(":guildId/dashboard")
	@Header("Cache-Control", "no-store")
	async snapshot(@Req() req: IncomingMessage, @Param("guildId") guildId: string) {
		const userId = await this.access.requireMember(req, guildId);
		return this.progression.withCurrentGuild(guildId, ({ guild, characters, nowMs }) => {
			const owner = characters[userId];
			const c = owner?.character;
			return {
				asOf: nowMs,
				guild: {
					name: guild.guildName, level: guild.guildLevel, members: guild.guildMemberCount,
					quest: guild.activeQuest, completed: guild.completedQuestCount,
					total: guild.totalContributionEarned,
					rate: guildContributionRate(Object.values(characters).map(row => row.character), guild),
				},
				character: c ? {
					name: c.Traits.Name, race: c.Traits.Race, className: c.Traits.Class, level: c.Traits.Level,
					experience: c.ExpBar, activity: c.kill, task: c.TaskBar, quest: c.Quests.at(-1) ?? null,
					questProgress: c.QuestBar, contribution: owner.guildContributionTotal,
				} : null,
			};
		});
	}
}

@Module({})
class AppModule {}

export function createApi(repository: GameRepository, token: string, access?: Access) {
	const progression = createProgressionService({ repository });
	return NestFactory.create({
		module: AppModule,
		controllers: [HealthController, BotController, ...(access ? [AuthController, DashboardController, MembershipController] : [])],
		providers: [
			{ provide: "ACCESS", useValue: access ?? null },
			{ provide: "PROGRESSION", useValue: progression },
			{ provide: "BOT_API_TOKEN", useValue: token },
			{ provide: "GUILDS", useValue: createGuildService(progression) },
			{ provide: "CHARACTERS", useValue: createCharacterService(progression) },
		],
	}, { abortOnError: false, logger: false });
}
