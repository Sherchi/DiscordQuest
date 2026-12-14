CREATE TABLE "characters" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"last_simulated_at_ms" bigint NOT NULL,
	"guild_contribution_total" double precision DEFAULT 0 NOT NULL,
	"character" jsonb NOT NULL,
	"name" text GENERATED ALWAYS AS ("character" #>> '{Traits,Name}') STORED NOT NULL,
	"level" integer GENERATED ALWAYS AS (("character" #>> '{Traits,Level}')::integer) STORED NOT NULL,
	CONSTRAINT "characters_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id"),
	CONSTRAINT "character_total_valid" CHECK ("characters"."guild_contribution_total" >= 0 AND "characters"."guild_contribution_total" < 'Infinity'),
	CONSTRAINT "character_time_valid" CHECK ("characters"."last_simulated_at_ms" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "guilds" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"guild_name" text NOT NULL,
	"guild_level" integer NOT NULL,
	"total_contribution_earned" double precision DEFAULT 0 NOT NULL,
	"last_simulated_at_ms" bigint NOT NULL,
	"suspended_at" timestamp with time zone,
	"progress" jsonb NOT NULL,
	CONSTRAINT "guild_level_positive" CHECK ("guilds"."guild_level" > 0),
	CONSTRAINT "guild_total_valid" CHECK ("guilds"."total_contribution_earned" >= 0 AND "guilds"."total_contribution_earned" < 'Infinity'),
	CONSTRAINT "guild_time_valid" CHECK ("guilds"."last_simulated_at_ms" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"user_id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_user_id_users_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "characters_user_idx" ON "characters" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "characters_rank_idx" ON "characters" USING btree ("guild_id","guild_contribution_total" DESC NULLS LAST,"user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expiry_idx" ON "sessions" USING btree ("expires_at");