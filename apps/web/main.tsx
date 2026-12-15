import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Bar = { position: number; max: number };
type Snapshot = {
	asOf: number;
	intervalMs: number;
	character: null | {
		name: string; level: number; race: string; className: string; contribution: number;
		stats: Record<string, number>; equipment: [string, string][]; spells: [string, string][];
		inventory: [string, number][]; load: Bar; gold: number; story: string; storyProgress: Bar;
		completedQuests: string[]; rate: number; rank: number; share: number;
		experience: Bar; activity: string; task: Bar; quest: string | null; questProgress: Bar;
	};
	guild: {
		name: string; level: number; members: number; completed: number; total: number; rate: number;
		rankings: { rank: number; userName: string; userLevel: number; userRace: string; userClass: string; contribution: number }[];
		upgrades: { name: string; level: number }[]; surplus: number;
		project: null | { name: string; level: number; progress: number; target: number };
		quest: null | { name: string; progress: number; target: number };
	};
};

const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format;
function Meter({ label, bar }: { label: string; bar: Bar }) {
	return <div className="meter">
		<div className="flex justify-between gap-3"><span>{label}</span>
			<span>{format(bar.position)} / {format(bar.max)}</span></div>
		<progress aria-label={label} value={bar.position} max={bar.max || 1} />
	</div>;
}

function TaskMeter({ data, bar }: { data: Snapshot; bar: Bar }) {
	const [elapsed, setElapsed] = useState(0);
	useEffect(() => {
		setElapsed(0);
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const start = performance.now();
		const limit = Math.min(data.intervalMs, Math.max(0, bar.max - bar.position));
		let frame: number;
		function animate(time: number) {
			const ms = Math.max(0, time - start);
			setElapsed(Math.min(Math.floor(ms), limit));
			if (ms < limit) frame = requestAnimationFrame(animate);
		}
		frame = requestAnimationFrame(animate);
		return () => cancelAnimationFrame(frame);
	}, [data, bar]);
	return <Meter label="Task (ms)" bar={{ position: bar.position + elapsed, max: bar.max }} />;
}

type Directory = {
	userId: string;
	servers: { id: string; name: string; character: { name: string; level: number } | null }[];
	invites: { id: string; name: string; url: string }[];
	unavailable: boolean;
	needsConsent: boolean;
};

function Overview({ directory, select }: { directory: Directory; select: (id: string) => void }) {
	const { servers, invites, unavailable, needsConsent } = directory;
	return <div className="grid gap-5">
		<section>
			<h2>Adventure log</h2>
			<h3>Your servers</h3>
			{needsConsent && <p>Sign in again to see servers where you haven’t created a character yet.</p>}
			{unavailable && <p>Discord couldn’t verify some servers. <a className="inline-link" href="?guild=all">Try again</a></p>}
			{!servers.length && !unavailable && !needsConsent && <p>No shared servers yet. Invite DiscordQuest below or ask a server manager to add it.</p>}
			<div className="server-list">
				{servers.map(({ id, name, character }) => <button key={id} onClick={() => select(id)}>
					<span className="badge" aria-hidden="true">{Array.from(name)[0]}</span>
					<span><strong>{name}</strong>
						<small>{character ? character.name + " · Level " + character.level : "View guild · No character yet"}</small>
					</span>
					<span aria-hidden="true">›</span>
				</button>)}
			</div>
		</section>
		<section className="guild">
			<h2>Invite DiscordQuest</h2>
			<p>{invites.length ? "Choose a server you manage to add the bot." : "No additional servers available to manage."}</p>
			{invites.map(invite => <a key={invite.id} className="invite" target="_blank" rel="noreferrer" href={invite.url}>
				<span>{invite.name}</span><span>Invite ↗</span>
			</a>)}
			<a className="inline-link" href="/api/auth/discord">{needsConsent ? "Connect Discord servers" : "Update server list via Discord"}</a>
		</section>
	</div>;
}

function Rows({ rows }: { rows: [string, string | number][] }) {
	return rows.length ? <ul className="rows">{rows.map(([name, value], index) =>
		<li key={index}><span>{name}</span><strong>{value}</strong></li>)}</ul> : <p>None yet</p>;
}

function Panels({ data, guildId }: { data: Snapshot; guildId: string }) {
	const { character: c, guild: g } = data;
	const hours = g.quest && g.rate > 0 ? Math.max(0, g.quest.target - g.quest.progress) / g.rate : null;
	return <div className="panels grid gap-5 md:grid-cols-2">
		<section tabIndex={0} aria-labelledby="character-panel">
			<h2 id="character-panel">Your character</h2>
			{c ? <>
				<h3>{c.name}</h3>
				<p>Level {c.level} · {c.race} · {c.className}</p>
				<Meter label="Experience" bar={c.experience} />
				<hr />
				<h4>Current activity</h4>
				<p>{c.activity || "Preparing for adventure"}</p>
				<TaskMeter key={data.asOf} data={data} bar={c.task} />
				<h4>Attributes</h4>
				<ul className="stats grid grid-cols-4 gap-2">{Object.entries(c.stats).map(([stat, value]) =>
					<li key={stat}>{stat}<strong>{value}</strong></li>)}</ul>
				<h4>Personal quest</h4>
				<p>{c.quest ?? "Waiting for the first quest"}</p>
				{c.quest && <Meter label="Quest (seconds)" bar={c.questProgress} />}
				<h4>Story</h4>
				<p>{c.story || "Prologue"}</p>
				<Meter label="Story (seconds)" bar={c.storyProgress} />
				{c.completedQuests.length > 0 && <details><summary>Completed quests ({c.completedQuests.length})</summary>
					<ul>{c.completedQuests.map((quest, i) => <li key={i}>{quest}</li>)}</ul></details>}
				<h4>Equipment</h4>
				<Rows rows={c.equipment} />
				<h4>Spell book</h4>
				<Rows rows={c.spells} />
				<h4>Inventory · {format(c.gold)} gold</h4>
				<Meter label="Load (cubits)" bar={c.load} />
				<Rows rows={c.inventory} />
			</> : <>
				<h3>Join the adventure</h3>
				<ol className="my-4 ml-5 list-decimal space-y-2">
					<li>Open a channel in this server where DiscordQuest is available.</li>
					<li>Type <code>/create</code> and choose a name, race and class.</li>
					<li>Submit the command. Your character will appear here automatically.</li>
				</ol>
				<a href={"https://discord.com/channels/" + guildId} target="_blank" rel="noreferrer">Open server in Discord ↗</a>
			</>}
		</section>
		<section className="guild" tabIndex={0} aria-labelledby="guild-panel">
			<h2 id="guild-panel">Server guild</h2>
			<h3>{g.name}</h3>
			<p>Level {g.level} · {g.members} {g.members === 1 ? "character" : "characters"}</p>
			<hr />
			<h4>Shared quest</h4>
			<p>{g.quest?.name ?? "No active quest"}</p>
			{g.quest && <Meter label="Guild progress" bar={{ position: g.quest.progress, max: g.quest.target }} />}
			{g.quest && <p className="estimate">{hours === null ? "Waiting for contributing characters" :
				"Estimated time remaining · " + (hours < 1 ? Math.ceil(hours * 60) + " min" : format(hours) + " hr")}</p>}
			<dl>
				<dt>Quests completed</dt><dd>{format(g.completed)}</dd>
				<dt>Guild output</dt><dd>{format(g.rate)} pts/hr</dd>
				<dt>Lifetime contribution</dt><dd>{format(g.total)} pts</dd>
			</dl>
			{c && <>
				<h4>Your impact</h4>
				<dl>
					<dt>Your contribution</dt><dd>{format(c.contribution)} pts</dd>
					<dt>Your output</dt><dd>{format(c.rate)} pts/hr</dd>
					<dt>Rank</dt><dd>#{c.rank}</dd>
					<dt>Share of current members’ work</dt><dd>{format(c.share)}%</dd>
				</dl>
			</>}
			<h4>Upgrade project</h4>
			{g.project ? <>
				<p>{g.project.name} → rank {g.project.level}</p>
				<Meter label="Project progress" bar={{ position: g.project.progress, max: g.project.target }} />
			</> : <p>No active project. Use /upgrade in Discord to start one.</p>}
			<Rows rows={g.upgrades.map(row => [row.name, "Rank " + row.level])} />
			<p>Saved surplus · {format(g.surplus)} pts</p>
			<small>Workshop and tavern effects are provisional.</small>
			<h4>Member rankings</h4>
			{g.rankings.length ? <ol className="rows">{g.rankings.map((row, index) =>
				<li key={index}><span>#{row.rank} · {row.userName}
					<small className="block">Level {row.userLevel} · {row.userRace} · {row.userClass}</small></span>
					<strong>{format(row.contribution)} pts</strong></li>)}</ol> : <p>No characters yet.</p>}
		</section>
	</div>;
}

function usePreference(key: string, choices: string[]) {
	const [value, setValue] = useState(() => {
		const saved = localStorage.getItem(key);
		return choices.find(choice => choice === saved) ?? choices[0]!;
	});
	const control = <select value={value} onChange={event => {
		setValue(event.target.value);
		localStorage.setItem(key, event.target.value);
	}}>
		{choices.map(choice => <option key={choice}>{choice}</option>)}
	</select>;
	return [value, control] as const;
}

function App() {
	const [theme, themeControl] = usePreference("dq.theme", ["Sky", "Orchid", "Midnight"]);
	const [wallpaper, wallpaperControl] = usePreference("dq.wallpaper", ["Hills", "Dusk", "Aurora"]);
	const [state, setState] = useState<"loading" | "in" | "out" | "error" | "overview" | "denied">("loading");
	const [directory, setDirectory] = useState<Directory>();
	const [selected, setSelected] = useState("");
	const [data, setData] = useState<Snapshot>();
	const [reconnecting, setReconnecting] = useState(false);
	const [version, refresh] = useState(0);
	function select(id: string) {
		if (!directory) return;
		localStorage.setItem("dq.guild." + directory.userId, id);
		history.replaceState(null, "", "?guild=" + encodeURIComponent(id));
		setData(undefined);
		setSelected(id);
		setState("loading");
		refresh(v => v + 1);
	}
	useEffect(() => {
		const controller = new AbortController();
		const options = { signal: controller.signal };
		let stream: EventSource | undefined;
		let retry: number | undefined;
		async function load() {
			const list = await fetch("/api/me/servers", options);
			if (list.status === 401) return setState("out");
			if (!list.ok) throw new Error();
			const result: Directory = await list.json();
			setDirectory(result);
			const saved = localStorage.getItem("dq.guild." + result.userId);
			const id = new URLSearchParams(location.search).get("guild") ??
				(result.servers.find(server => server.id === saved)?.id ?? "all");
			setSelected(id);
			if (id === "all") return setState("overview");
			if (!/^[1-9]\d{16,19}$/.test(id)) return setState("denied");
			if (controller.signal.aborted) return;
			const base = "/api/guilds/" + id;
			const source = stream = new EventSource(base + "/dashboard/stream");
			function revoke(reason: "out" | "denied") {
				if (controller.signal.aborted) return;
				source.close();
				setData(undefined);
				setDirectory(undefined);
				setReconnecting(false);
				setState(reason);
			}
			source.addEventListener("revoked", event => revoke(event.data === "out" ? "out" : "denied"));
			source.onmessage = event => {
				if (controller.signal.aborted) return;
				setData(JSON.parse(event.data));
				setReconnecting(false);
				setState("in");
			};
			source.onerror = async () => {
				if (controller.signal.aborted) return;
				setReconnecting(true);
				if (source.readyState !== EventSource.CLOSED) return;
				// EventSource hides HTTP status and stops retrying on rejected handshakes.
				const response = await fetch(base + "/access", options).catch(() => null);
				if (controller.signal.aborted) return;
				if (response?.status === 401) return revoke("out");
				if (response?.status === 403) return revoke("denied");
				retry = window.setTimeout(() => refresh(v => v + 1), 3000);
			};
		}
		load().catch(() => { if (!controller.signal.aborted) setState("error"); });
		return () => {
			controller.abort();
			stream?.close();
			clearTimeout(retry);
		};
	}, [version]);
	async function logout() {
		try {
			const response = await fetch("/api/auth/logout", { method: "POST" });
			if (!response.ok) throw new Error();
			location.replace("/");
		} catch { setState("error"); }
	}
	return <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-7"
		data-theme={theme} data-wallpaper={wallpaper}>
		<header className="mb-6 flex flex-wrap items-center justify-between gap-3">
			<h1><span aria-hidden="true">✦</span> DiscordQuest</h1>
			{directory && state !== "out" && <>
				<select className="switcher" aria-label="Server" value={selected} onChange={e => select(e.target.value)}>
					<option value="all">All servers</option>
					{directory.servers.map(server => <option key={server.id} value={server.id}>{server.name}</option>)}
					{selected !== "all" && !directory.servers.some(server => server.id === selected) &&
						<option value={selected}>{data?.guild.name ?? "Selected server"}</option>}
				</select>
				<button onClick={logout}>Sign out</button>
			</>}
		</header>
		{state === "overview" && directory ? <Overview directory={directory} select={select} /> :
		state === "in" && data ? <>
			<Panels data={data} guildId={selected} />
			<footer className="mt-4 flex flex-wrap items-center gap-3">
				<label>Theme {themeControl}</label>
				<label>Wallpaper {wallpaperControl}</label>
				<span className="status">{reconnecting ? "Reconnecting…" : "Updated " + new Date(data.asOf).toLocaleTimeString()}</span>
				<button onClick={() => refresh(version + 1)}>↻ Refresh</button>
			</footer>
		</> : <section className="mx-auto max-w-md text-center">
			{state === "loading" && <p>{reconnecting ? "Reconnecting…" : "Checking your session…"}</p>}
			{state === "out" && <>
				<h3>Adventure log</h3>
				<p>Check your character and your guild’s shared quest.</p>
				<a href="/api/auth/discord">Sign in with Discord</a>
			</>}
			{state === "denied" && <p>You don’t have access to this guild. <a href="?guild=all">All servers</a></p>}
			{state === "error" && <p>Couldn’t reach your adventure log. <a href="">Try again</a></p>}
		</section>}
	</main>;
}

createRoot(document.getElementById("root")!).render(<App />);
