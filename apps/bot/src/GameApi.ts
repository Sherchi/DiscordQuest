import type { CharacterState } from "@discordquest/game/CharacterState";
import type { PlayerKey } from "@discordquest/game/CharacterService";
import { GameError, type GameErrorCode } from "@discordquest/game/Error";
import type { BotServices } from "./Bot";

const codes = new Set<GameErrorCode>([
	"CHARACTER_EXISTS", "INVALID_OPTION", "FORBIDDEN", "UPGRADE_LOCKED",
	"INSUFFICIENT_CONTRIBUTION", "UPDATING", "CORRUPT_SAVE",
]);

function guildPath(guildId: string) {
	return "/internal/bot/guilds/" + encodeURIComponent(guildId);
}

function playerPath({ guildId, userId }: PlayerKey) {
	return guildPath(guildId) + "/characters/" + encodeURIComponent(userId);
}

export function createApiServices(token: string, origin = "http://127.0.0.1:3000"): BotServices {
	async function request<T>(path: string, method = "GET", body?: object): Promise<T> {
		// A timed-out write may already have committed. Never replay it automatically.
		const response = await fetch(origin + path, {
			method, redirect: "error", signal: AbortSignal.timeout(10000),
			headers: { authorization: "Bearer " + token, "content-type": "application/json" },
			...(body && { body: JSON.stringify(body) }),
		});
		const result = await response.json();
		if (!response.ok) {
			const code = (result as { code?: GameErrorCode } | null)?.code;
			if (code && codes.has(code)) throw new GameError(code, code);
			throw new Error("Game API request failed.");
		}
		return result as T;
	}

	return {
		async suspendGuild(guildId) { await request(guildPath(guildId) + "/suspend", "POST"); },
		membership: {
			async reconcile() { await request("/internal/bot/membership/reconcile", "POST"); },
			async verify(guildId, userId) {
				await request("/internal/bot/membership/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(userId), "POST");
			},
		},
		characters: {
			async createPlayerCharacter({ guildId, userId, name, race, class: characterClass }) {
				const result = await request<{ character: CharacterState }>(
					playerPath({ guildId, userId }), "POST", { name, race, class: characterClass },
				);
				return result.character;
			},
			async getPlayerCharacter(player) {
				const result = await request<{ character: CharacterState | null }>(playerPath(player));
				return result.character;
			},
		},
		guilds: {
			ensureGuild: (guildId, serverName) => request(guildPath(guildId), "PUT", { serverName }),
			getGuild: guildId => request(guildPath(guildId)),
			getLeaderboard: guildId => request(guildPath(guildId) + "/leaderboard"),
			startUpgrade: (player, upgradeId) => request(playerPath(player) + "/upgrades", "POST", { upgradeId }),
		},
	};
}
