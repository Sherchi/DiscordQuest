import { sql } from "drizzle-orm";
import {
	bigint, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp,
} from "drizzle-orm/pg-core";
import type { CharacterState } from "@discordquest/game/CharacterState";
import type { GuildState } from "@discordquest/game/GuildState";

// Preserve Discord IDs exactly, even when they exceed JavaScript's safe integer range.
export const users = pgTable("users", {
	userId: text("user_id").primaryKey(),
	createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Derive guildMemberCount from the character rows when loading a guild.
type GuildProgress = Pick<GuildState, "completedQuestCount" | "activeQuest" | "upgrades" |
	"activeProject" | "questCarry" | "upgradeCarry">;

export const guilds = pgTable("guilds", {
	guildId: text("guild_id").primaryKey(),
	guildName: text("guild_name").notNull(),
	guildLevel: integer("guild_level").notNull(),
	totalContributionEarned: doublePrecision("total_contribution_earned").notNull().default(0),
	lastSimulatedAtMs: bigint("last_simulated_at_ms", { mode: "number" }).notNull(),
	suspendedAt: timestamp("suspended_at", { withTimezone: true }),
	progress: jsonb("progress").$type<GuildProgress>().notNull(),
}, t => [
	check("guild_level_positive", sql`${t.guildLevel} > 0`),
	check("guild_total_valid", sql`${t.totalContributionEarned} >= 0 AND ${t.totalContributionEarned} < 'Infinity'`),
	check("guild_time_valid", sql`${t.lastSimulatedAtMs} BETWEEN 0 AND 9007199254740991`),
]);

export const characters = pgTable("characters", {
	guildId: text("guild_id").notNull().references(() => guilds.guildId, { onDelete: "cascade" }),
	userId: text("user_id").notNull().references(() => users.userId, { onDelete: "cascade" }),
	lastSimulatedAtMs: bigint("last_simulated_at_ms", { mode: "number" }).notNull(),
	guildContributionTotal: doublePrecision("guild_contribution_total").notNull().default(0),
	character: jsonb("character").$type<CharacterState>().notNull(),
	// Read-only projections keep lists in sync with the simulation's traits.
	name: text("name").generatedAlwaysAs(sql`"character" #>> '{Traits,Name}'`).notNull(),
	level: integer("level").generatedAlwaysAs(sql`("character" #>> '{Traits,Level}')::integer`).notNull(),
}, t => [
	primaryKey({ columns: [t.guildId, t.userId] }),
	index("characters_user_idx").on(t.userId),
	index("characters_rank_idx").on(t.guildId, t.guildContributionTotal.desc(), t.userId),
	check("character_total_valid", sql`${t.guildContributionTotal} >= 0 AND ${t.guildContributionTotal} < 'Infinity'`),
	check("character_time_valid", sql`${t.lastSimulatedAtMs} BETWEEN 0 AND 9007199254740991`),
]);

export const sessions = pgTable("sessions", {
	tokenHash: text("token_hash").primaryKey(),
	// Discovery only. Every game read still requires a current membership check.
	servers: jsonb("servers").$type<{ id: string; name: string; canInvite: boolean }[]>(),
	userId: text("user_id").notNull().references(() => users.userId, { onDelete: "cascade" }),
	expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, t => [
	index("sessions_user_idx").on(t.userId),
	index("sessions_expiry_idx").on(t.expiresAt),
]);
