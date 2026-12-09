import { randomUUID } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type APIEmbed, type ButtonInteraction, type ChatInputCommandInteraction } from "discord.js";
import { buildErrorReply } from "./Views";

export interface PaginationApi {
	open(interaction: ChatInputCommandInteraction, pages: APIEmbed[], refresh: () => Promise<APIEmbed[]>): Promise<void>;
	handleButton(interaction: ButtonInteraction): Promise<boolean>;
	clear(): void;
}

interface PageSession {
	owner: string;
	guildId: string;
	messageId: string | null;
	pages: APIEmbed[];
	page: number;
	expiresAt: number;
	refresh(): Promise<APIEmbed[]>;
	pending: Promise<void>;
}

export function createPagination(options: { now?: () => number; ttlMs?: number; limit?: number } = {}): PaginationApi {
	const sessions = new Map<string, PageSession>();
	const now = options.now ?? Date.now;
	const ttl = options.ttlMs ?? 10 * 60_000;
	const limit = options.limit ?? 512;
	if (!Number.isFinite(ttl) || ttl <= 0 || !Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Invalid pagination limits.");
	return {
		async open(interaction, pages, refresh) {
			if (!interaction.guildId || !pages.length) throw new Error("A server and page are required.");
			prune();
			while (sessions.size >= limit) sessions.delete(sessions.keys().next().value!);
			const token = randomUUID().replaceAll("-", "");
			const session: PageSession = { owner: interaction.user.id, guildId: interaction.guildId, messageId: null,
				pages: structuredClone(pages), page: 0, expiresAt: now() + ttl, refresh, pending: Promise.resolve() };
			sessions.set(token, session);
			try {
				const message = await interaction.editReply(payload(token, session));
				session.messageId = message?.id ?? null;
			} catch (error) { sessions.delete(token); throw error; }
		},
		async handleButton(interaction) {
			if (!interaction.customId.startsWith("dq:")) return false;
			prune();
			const match = /^dq:([a-f0-9]{32}):(page|refresh):(\d+)$/.exec(interaction.customId);
			const session = match ? sessions.get(match[1]!) : undefined;
			if (!session || !match) {
				await interaction.reply({ content: "These pages have expired or the bot restarted. Run the command again.", flags: MessageFlags.Ephemeral });
				return true;
			}
			if (session.owner !== interaction.user.id || session.guildId !== interaction.guildId || session.messageId !== interaction.message.id) {
				await interaction.reply({ content: "These controls belong to the person who opened this message. Run your own command to open pages.", flags: MessageFlags.Ephemeral });
				return true;
			}
			const page = Number(match[3]);
			if (!Number.isSafeInteger(page) || page < 0 || page >= session.pages.length) {
				await interaction.reply({ content: "That page is unavailable. Run the command again.", flags: MessageFlags.Ephemeral });
				return true;
			}
			// Acknowledge before joining the per-message queue or doing backend work.
			await interaction.deferUpdate();
			const task = session.pending.catch(() => undefined).then(async () => {
				if (match[2] === "refresh") {
					const pages = await session.refresh();
					if (!pages.length) throw new Error("No refreshed pages.");
					session.pages = structuredClone(pages);
					session.page = Math.min(session.page, pages.length - 1);
				} else session.page = Math.min(page, session.pages.length - 1);
				session.expiresAt = now() + ttl;
				await interaction.editReply(payload(match[1]!, session));
			});
			session.pending = task;
			try { await task; }
			catch (error) {
				await interaction.followUp(buildErrorReply(error));
			}
			return true;
		},
		clear() { sessions.clear(); },
	};

	function prune() {
		for (const [token, session] of sessions) if (session.expiresAt <= now()) sessions.delete(token);
	}
}

function payload(token: string, session: PageSession) {
	const id = (action: string, page: number) => `dq:${token}:${action}:${Math.max(0, page)}`;
	const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(id("page", session.page - 1)).setLabel("Previous").setEmoji("◀️").setStyle(ButtonStyle.Secondary).setDisabled(session.page === 0),
		new ButtonBuilder().setCustomId(`dq:${token}:status`).setLabel(`${session.page + 1} / ${session.pages.length}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
		new ButtonBuilder().setCustomId(id("page", session.page + 1)).setLabel("Next").setEmoji("▶️").setStyle(ButtonStyle.Secondary).setDisabled(session.page === session.pages.length - 1),
		new ButtonBuilder().setCustomId(id("refresh", session.page)).setLabel("Refresh").setEmoji("🔄").setStyle(ButtonStyle.Primary),
	);
	const embed = { ...session.pages[session.page]!, footer: { text: `Page ${session.page + 1}/${session.pages.length} • Snapshot: Refresh for current progress • Controls expire after 10 minutes idle` } };
	return { content: "", embeds: [embed], components: [row], allowedMentions: { parse: [] as const } };
}
