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
	close(): void;
};

type Watch = {
	viewers: Set<Viewer>;
	timer: NodeJS.Timeout;
	busy: boolean;
};

export class LiveDashboards {
	private readonly watches = new Map<string, Watch>();

	constructor(private readonly progression: ProgressionServiceApi, readonly intervalMs: number) {}

	// The controller has already authenticated the first viewer for the immediate tick.
	join(id: string, viewer: Viewer) {
		let watch = this.watches.get(id);
		if (!watch) {
			const group: Watch = {
				viewers: new Set([viewer]), busy: false,
				timer: setInterval(() => void this.tick(id, group), this.intervalMs),
			};
			this.watches.set(id, group);
			watch = group;
			void this.tick(id, group, true);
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

	private async tick(id: string, watch: Watch, initial = false) {
		if (watch.busy) return;
		watch.busy = true;
		const batch = [...watch.viewers];
		const disconnect = (viewer: Viewer) => {
			this.leave(id, watch, viewer);
			viewer.close();
		};
		try {
			if (!initial) await Promise.all(batch.map(async viewer => {
				try {
					if (await viewer.verify() === viewer.userId) return;
				} catch { /* Fail closed. EventSource can reconnect after a transient failure. */ }
				disconnect(viewer);
			}));
			const users = new Set(batch.filter(v => watch.viewers.has(v)).map(v => v.userId));
			if (!users.size) return;
			const updates = await this.progression.withCurrentGuild(id, ctx => dashboards(ctx, users));
			for (const viewer of batch) {
				if (watch.viewers.has(viewer)) viewer.send(updates.get(viewer.userId)!);
			}
		} catch {
			for (const viewer of batch) if (watch.viewers.has(viewer)) disconnect(viewer);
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
