import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { GameError } from "@discordquest/game/Error";
import type { CurrentGuildContext, ProgressionServiceApi } from "@discordquest/game/ProgressionService";
import { guildContributionRate } from "@discordquest/game/GuildProgression";

export function dashboards({ guild, characters, nowMs }: CurrentGuildContext, users: Set<string>) {
	const shared = {
		name: guild.guildName, level: guild.guildLevel, members: guild.guildMemberCount,
		quest: guild.activeQuest, completed: guild.completedQuestCount,
		total: guild.totalContributionEarned,
		rate: guildContributionRate(Object.values(characters).map(row => row.character), guild),
	};
	return new Map(Array.from(users, id => {
		const owner = characters[id];
		const c = owner?.character;
		return [id, {
			asOf: nowMs, guild: shared,
			character: c ? {
				name: c.Traits.Name, race: c.Traits.Race, className: c.Traits.Class, level: c.Traits.Level,
				experience: c.ExpBar, activity: c.kill, task: c.TaskBar, quest: c.Quests.at(-1) ?? null,
				questProgress: c.QuestBar, contribution: owner.guildContributionTotal,
			} : null,
		}] as const;
	}));
}

type Viewer = {
	userId: string;
	verify(): Promise<string>;
	send(snapshot: ReturnType<typeof dashboards> extends Map<string, infer T> ? T : never): void;
	close(reason?: "out" | "denied"): void;
};

type Watch = {
	viewers: Set<Viewer>;
	timer: NodeJS.Timeout;
	busy: boolean;
};

export class LiveDashboards {
	private readonly watches = new Map<string, Watch>();

	constructor(private readonly progression: ProgressionServiceApi, readonly intervalMs: number) {}

	join(id: string, viewer: Viewer) {
		let watch = this.watches.get(id);
		if (!watch) {
			const group: Watch = {
				viewers: new Set([viewer]), busy: false,
				timer: setInterval(() => void this.tick(id, group), this.intervalMs),
			};
			this.watches.set(id, group);
			watch = group;
			void this.tick(id, group);
		} else {
			watch.viewers.add(viewer);
		}
		return () => this.leave(id, watch, viewer);
	}

	private leave(id: string, watch: Watch, viewer: Viewer) {
		if (watch.viewers.delete(viewer) && !watch.viewers.size) {
			clearInterval(watch.timer);
			this.watches.delete(id);
		}
	}

	private async tick(id: string, watch: Watch) {
		if (watch.busy) return;
		watch.busy = true;
		const batch = [...watch.viewers];
		try {
			const users = new Set(batch.map(v => v.userId));
			const updates = await this.progression.withCurrentGuild(id, ctx => dashboards(ctx, users));
			// Catch-up can take seconds. Check each viewer immediately before delivery.
			await Promise.all(batch.map(async viewer => {
				if (!watch.viewers.has(viewer)) return;
				try {
					if (await viewer.verify() !== viewer.userId) throw new UnauthorizedException();
					if (watch.viewers.has(viewer)) viewer.send(updates.get(viewer.userId)!);
				} catch (error) {
					this.leave(id, watch, viewer);
					viewer.close(error instanceof UnauthorizedException ? "out" :
						error instanceof ForbiddenException ? "denied" : undefined);
				}
			}));
		} catch (error) {
			for (const viewer of batch) if (watch.viewers.has(viewer)) {
				this.leave(id, watch, viewer);
				viewer.close(error instanceof GameError && error.code === "FORBIDDEN" ? "denied" : undefined);
			}
		} finally {
			watch.busy = false;
		}
	}

	onModuleDestroy() {
		for (const [id, watch] of this.watches) {
			for (const viewer of watch.viewers) {
				this.leave(id, watch, viewer);
				viewer.close();
			}
		}
	}
}
