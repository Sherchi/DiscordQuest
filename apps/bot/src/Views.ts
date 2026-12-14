import { escapeMarkdown, MessageFlags, type APIEmbed, type InteractionReplyOptions } from "discord.js";
import type { CharacterState, ProgressState } from "@discordquest/game/CharacterState";
import type { GuildSnapshot, GuildLeaderboardSnapshot } from "@discordquest/game/GuildState";
import { GameError } from "@discordquest/game/Error";
import { getGuildUpgradeDefinition } from "@discordquest/game/GuildUpgradeData";

export type EmbedPayload = APIEmbed;
export type ReplyPayload = InteractionReplyOptions;

// Existing API now returns one page. Full page lists are built separately.
export function buildCharacterEmbed(character: CharacterState): EmbedPayload {
	return buildCharacterPages(character)[0]!;
}

export function buildCharacterPages(character: CharacterState): EmbedPayload[] {
	const stats = character.Stats;
	const gold = character.Inventory.find(([name]) => name === "Gold")?.[1] ?? 0;
	const base = { color: 0x7e57c2, timestamp: new Date(character.stamp).toISOString() };
	const pages: EmbedPayload[] = [fitEmbed({
		...base,
		title: `${character.Traits.Name} — Level ${character.Traits.Level}`,
		description: `${character.Traits.Race} • ${character.Traits.Class}`,
		fields: [
			{ name: "Activity", value: `${character.kill}\n${formatProgress(character.TaskBar, "ms")}` },
			{ name: "Stats", value: `STR ${stats.STR}  CON ${stats.CON}  DEX ${stats.DEX}\nINT ${stats.INT}  WIS ${stats.WIS}  CHA ${stats.CHA}\nHP Max ${stats["HP Max"]}  MP Max ${stats["MP Max"]}` },
			{ name: "Experience", value: formatProgress(character.ExpBar, "XP"), inline: true },
			{ name: "Gold", value: String(gold), inline: true },
		],
	})];
	const sections: [string, string[]][] = [
		["Equipment", Object.entries(character.Equips).filter(([, value]) => value).map(([slot, value]) => `${slot}: ${value}`)],
		["Spell book", character.Spells.map(([name, rank]) => `${name} ${rank}`)],
		["Inventory", [`Load: ${formatProgress(character.EncumBar, "cubits")}`, ...character.Inventory.filter(([name]) => name !== "Gold").map(([name, count]) => `${count} × ${name}`)]],
		["Story", [`${character.bestplot}\n${formatProgress(character.PlotBar, "seconds")}`, `Personal quest: ${formatProgress(character.QuestBar, "seconds")}`, ...character.Quests.map((quest, i) => `${i === character.Quests.length - 1 ? "Current" : "Completed"}: ${quest}`)]],
	];
	for (const [section, rows] of sections) {
		pages.push(...rowPages(`${section} — ${character.Traits.Name}`, rows, base));
	}
	return pages;
}

export function buildGuildEmbed(snapshot: GuildSnapshot): EmbedPayload {
	return buildGuildPages(snapshot)[0]!;
}

export function buildGuildPages(snapshot: GuildSnapshot): EmbedPayload[] {
	const { guild, members, contributionPerHour } = snapshot;
	const quest = guild.activeQuest;
	const project = guild.activeProject;
	const base = { color: 0x3b927f, timestamp: new Date(guild.lastSimulatedAtMs).toISOString() };
	const pages = [fitEmbed({
		...base, title: guild.guildName, description: `Guild level ${guild.guildLevel} • ${members.length} registered characters`,
		fields: [
			{ name: "Contribution rate", value: `${points(contributionPerHour)} points/hour` },
			{ name: "Guild lifetime contribution", value: `${points(guild.totalContributionEarned)} points` },
			{ name: "Shared quest", value: quest ? `${quest.name}\n${formatWork(quest.progress, quest.target)}` : "No active quest" },
			{ name: "Quest estimate", value: quest && contributionPerHour > 0 ? `${points((quest.target - quest.progress) / contributionPerHour)} hours at the current rate` : "Waiting for contributing characters" },
			{ name: "Completed quests", value: String(guild.completedQuestCount) },
			{ name: "Upgrade project", value: project ? `${getGuildUpgradeDefinition(project.upgradeId)?.name ?? project.upgradeId} → rank ${project.targetLevel}\n${formatWork(project.progress, project.target)}` : "No active project. Use /upgrade to start one." },
		],
	})];
	pages.push(...rowPages(`${guild.guildName} — Projects`, [
		project ? `${getGuildUpgradeDefinition(project.upgradeId)?.name ?? project.upgradeId}: researching rank ${project.targetLevel}\n${formatWork(project.progress, project.target)}` : "No active upgrade project.",
		`Saved project surplus: ${points(guild.upgradeCarry)} points`,
		...guild.upgrades.map((upgrade) => `${getGuildUpgradeDefinition(upgrade.upgradeId)?.name ?? upgrade.upgradeId}: rank ${upgrade.level}`),
		"Workshop and tavern currently award ranks; their balance/effects remain provisional.",
	], base));
	pages.push(...rowPages(`${guild.guildName} — Members`, [...members].sort((a, b) => b.contribution - a.contribution).map((member) => `${member.userName} • Lv ${member.userLevel} ${member.userRace} ${member.userClass}\n${points(member.contribution)} lifetime guild contribution`), base));
	return pages;
}

export function buildLeaderboardPages(snapshot: GuildLeaderboardSnapshot): EmbedPayload[] {
	const { guild, entries, contributionPerHour } = snapshot;
	const rows = entries.length ? entries.map((member) => `${member.rank}. ${member.userName} • Lv ${member.userLevel} ${member.userRace} ${member.userClass}\n${points(member.contribution)} earned guild contribution`) : ["No characters yet. Use /create to join this guild."];
	return rowPages(`${guild.guildName} — Contribution leaderboard`, rows, {
		color: 0x3b927f,
		timestamp: new Date(guild.lastSimulatedAtMs).toISOString(),
		description: `Guild lifetime: ${points(guild.totalContributionEarned)} points\nCurrent output: ${points(contributionPerHour)} points/hour`,
	});
}

export function buildHelpPages(): EmbedPayload[] {
	return [
		{
			color: 0x7e57c2,
			title: "DiscordQuest — Your character",
			description:
				"Create a character and let it adventure automatically. " +
				"Check back whenever you want to see its progress.",
			fields: [
				{
					name: "/create",
					value: "Choose your character's name, race, and class. Each server has its own character.",
				},
				{
					name: "/character",
					value: "View your stats, equipment, spells, inventory, and personal adventures.",
				},
			],
		},
		{
			color: 0x3b927f,
			title: "DiscordQuest — Your guild",
			description:
				"Your character automatically joins this server's guild. " +
				"Members contribute toward shared quests and upgrade projects.",
			fields: [
				{
					name: "/guild",
					value: "View the guild's quest, contribution rate, projects, and members.",
				},
				{
					name: "/leaderboard",
					value: "Rank this server's characters by accumulated guild contribution and see the permanent guild lifetime total.",
				},
				{
					name: "/upgrade",
					value: "Start an available guild upgrade project. You must have a character in this server.",
				},
				{
					name: "/help",
					value: "Open this guide.",
				},
				{
					name: "Page controls",
					value: "Use ◀️ Previous and ▶️ Next to browse. Use 🔄 Refresh on character and guild pages to see current progress.",
				},
			],
		},
	];
}

export function buildErrorReply(error: unknown): ReplyPayload {
	let content = "I couldn't complete that request. Please try again shortly.";
	if (error instanceof GameError) {
		const messages: Record<string, string> = {
			CHARACTER_EXISTS: "You already have a character here. Use /character to view it.",
			INVALID_OPTION: "Check the command options and try again inside a server.",
			FORBIDDEN: "Create a character in this server before starting a guild project.",
			UPGRADE_LOCKED: "Choose an available upgrade. A different project may already be active.",
			INSUFFICIENT_CONTRIBUTION: "That project is still in progress.",
			UPDATING: "The guild is catching up. Use the command or Refresh again shortly.",
			CORRUPT_SAVE: "The saved game could not be read. Its data has been left untouched.",
		};
		content = messages[error.code] ?? content;
	} else if (error instanceof Error && [
		"Use these commands inside a server.",
		"Enter a name of 1–80 characters and choose a valid race and class.",
		"You already have a character in this server.",
	].includes(error.message)) {
		content = error.message === "You already have a character in this server." ? "You already have a character here. Use /character to view it." : error.message;
	}
	return { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

function formatProgress(bar: ProgressState, unit: string): string {
	if (unit === "cubits") return `${bar.position}/${bar.max} cubits`;
	const meter = progressMeter(bar.position, bar.max);
	if (unit === "ms") return `${meter}\n${(Math.max(0, bar.max - bar.position) / 1000).toFixed(1)}s remaining`;
	return `${meter}\n${points(bar.position)}/${points(bar.max)} ${unit}`;
}

function formatWork(progress: number, target: number): string {
	return `${progressMeter(progress, target)}\n${points(progress)}/${points(target)} contribution points`;
}

function progressMeter(progress: number, target: number): string {
	const fraction = target > 0 ? Math.max(0, Math.min(1, progress / target)) : 0;
	const filled = Math.floor(fraction * 10);
	return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)} ${Math.floor(fraction * 100)}%`;
}

function points(value: number): string {
	return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function rowPages(title: string, rows: readonly string[], base: Pick<APIEmbed, "color" | "timestamp" | "description">): APIEmbed[] {
	// Small raw chunks also leave room for Markdown escaping and Discord field limits.
	const chunks: string[] = [];
	let current = "";
	for (const row of rows.length ? rows : ["None yet"]) {
		const parts: string[] = [];
		let part = "";
		for (const char of row) {
			if (part.length + char.length > 400) { parts.push(part); part = ""; }
			part += char;
		}
		if (part) parts.push(part);
		for (const piece of parts.length ? parts : [""]) {
			if (current && current.length + piece.length + 1 > 400) { chunks.push(current); current = ""; }
			current += `${piece}\n`;
		}
	}
	if (current) chunks.push(current);
	const pages: APIEmbed[] = [];
	for (let i = 0; i < chunks.length; i += 5) {
		pages.push(fitEmbed({ ...base, title, fields: chunks.slice(i, i + 5).map((value, index) => ({ name: `Details ${i + index + 1}`, value })) }));
	}
	return pages;
}

function fitEmbed(payload: EmbedPayload): EmbedPayload {
	let budget = 5700; // Pagination appends a small footer.
	const fitText = (value: string, limit: number): string => {
		const text = escapeMarkdown(value);
		const length = Math.max(0, Math.min(limit, budget));
		const result = text.length <= length ? text : `${text.slice(0, Math.max(0, length - 1))}${length ? "…" : ""}`;
		budget -= result.length;
		return result;
	};
	const result: APIEmbed = { color: payload.color ?? 0x7e57c2, title: fitText(payload.title ?? "Info", 256), description: fitText(payload.description ?? "", 200) };
	if (payload.timestamp) result.timestamp = payload.timestamp;
	if (payload.footer) result.footer = { text: fitText(payload.footer.text, 1800) };
	result.fields = (payload.fields ?? []).slice(0, 25).map((field) => ({ ...field, name: fitText(field.name || "Info", 256), value: fitText(field.value || "—", 1024) }));
	return result;
}
