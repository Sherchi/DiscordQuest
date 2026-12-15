import type { PlayerKey } from "./CharacterService";
import type { GuildSnapshot, GuildState, GuildLeaderboardSnapshot } from "./GuildState";
import type { CurrentGuildContext, ProgressionServiceApi } from "./ProgressionService";
import { guildContributionRate, startGuildUpgrade, advanceGuild } from "./GuildProgression";
import { GameError } from "./Error";
import { assertId } from "../storage/GameRepository";

export interface GuildServiceApi {
	ensureGuild(guildId: string, serverName: string): Promise<GuildState>;
	getGuild(guildId: string): Promise<GuildSnapshot>;
	getLeaderboard(guildId: string): Promise<GuildLeaderboardSnapshot>;
	startUpgrade(player: PlayerKey, upgradeId: string): Promise<GuildSnapshot>;
}

export function createGuildService(progression: ProgressionServiceApi): GuildServiceApi {
	return {
		ensureGuild: (guildId, serverName) => progression.ensureGuild(guildId, serverName),
		getGuild: (guildId) => progression.withCurrentGuild(guildId, makeGuildSnapshot),
		getLeaderboard: (guildId) => progression.withCurrentGuild(guildId, makeGuildLeaderboard),
		async startUpgrade(player, upgradeId) {
			assertId(player.userId);
			return progression.withCurrentGuild(player.guildId, (context) => {
				if (!Object.hasOwn(context.characters, player.userId)) throw new GameError("FORBIDDEN", "Create a character in this server before starting a guild project.");
				startGuildUpgrade(context.guild, upgradeId, context.nowMs);
				advanceGuild(context.guild, [], 0); // Apply saved project surplus, if any.
				return makeGuildSnapshot(context);
			});
		},
	};
}

function makeGuildSnapshot(context: CurrentGuildContext): GuildSnapshot {
	const characters = Object.values(context.characters);
	return {
		guild: context.guild,
		members: characters.map((record) => ({
			userId: record.userId, userName: record.character.Traits.Name,
			userLevel: record.character.Traits.Level, userRace: record.character.Traits.Race,
			userClass: record.character.Traits.Class, contribution: record.guildContributionTotal,
		})),
		contributionPerHour: guildContributionRate(characters.map((record) => record.character), context.guild),
		serverTimeMs: context.nowMs, pending: false,
	};
}

export function makeGuildLeaderboard(context: CurrentGuildContext): GuildLeaderboardSnapshot {
	const snapshot = makeGuildSnapshot(context);
	const sorted = snapshot.members.sort((a, b) => b.contribution - a.contribution
		|| (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
	let rank = 0;
	const entries = sorted.map((member, index) => {
		if (index === 0 || member.contribution !== sorted[index - 1]!.contribution) rank = index + 1;
		return { ...member, rank };
	});
	return { guild: snapshot.guild, entries, contributionPerHour: snapshot.contributionPerHour, serverTimeMs: snapshot.serverTimeMs };
}
