import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Bar = { position: number; max: number };
type Snapshot = {
	asOf: number;
	character: null | {
		name: string; level: number; race: string; className: string; contribution: number;
		experience: Bar; activity: string; task: Bar; quest: string | null; questProgress: Bar;
	};
	guild: {
		name: string; level: number; members: number; completed: number; total: number; rate: number;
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

function Panels({ data }: { data: Snapshot }) {
	const { character: c, guild: g } = data;
	return <div className="grid gap-5 md:grid-cols-2">
		<section>
			<h2>Your character</h2>
			{c ? <>
				<h3>{c.name}</h3>
				<p>Level {c.level} · {c.race} · {c.className}</p>
				<Meter label="Experience" bar={c.experience} />
				<hr />
				<h4>Current activity</h4>
				<p>{c.activity || "Preparing for adventure"}</p>
				<Meter label="Task (ms)" bar={c.task} />
				<h4>Personal quest</h4>
				<p>{c.quest ?? "Waiting for the first quest"}</p>
				{c.quest && <Meter label="Progress" bar={c.questProgress} />}
			</> : <p>Use <code>/create</code> in this Discord server to start your adventure.</p>}
		</section>
		<section className="guild">
			<h2>Server guild</h2>
			<h3>{g.name}</h3>
			<p>Level {g.level} · {g.members} {g.members === 1 ? "character" : "characters"}</p>
			<hr />
			<h4>Shared quest</h4>
			<p>{g.quest?.name ?? "No active quest"}</p>
			{g.quest && <Meter label="Guild progress" bar={{ position: g.quest.progress, max: g.quest.target }} />}
			<dl>
				<dt>Quests completed</dt><dd>{format(g.completed)}</dd>
				<dt>Guild output</dt><dd>{format(g.rate)} pts/hr</dd>
				<dt>Lifetime contribution</dt><dd>{format(g.total)} pts</dd>
				{c && <><dt>Your contribution</dt><dd>{format(c.contribution)} pts</dd></>}
			</dl>
		</section>
	</div>;
}

function App() {
	const [state, setState] = useState<"loading" | "in" | "out" | "error" | "empty" | "denied">("loading");
	const [data, setData] = useState<Snapshot>();
	const [version, refresh] = useState(0);
	useEffect(() => {
		const controller = new AbortController();
		const options = { signal: controller.signal };
		async function load() {
			const selected = new URLSearchParams(location.search).get("guild");
			let id = selected;
			if (!id) {
				const list = await fetch("/api/me/guilds", options);
				if (list.status === 401) return setState("out");
				if (!list.ok) throw new Error();
				id = (await list.json())[0]?.id;
				if (!id) return setState("empty");
			}
			if (!/^[1-9]\d{16,19}$/.test(id)) return setState("denied");
			const response = await fetch("/api/guilds/" + id + "/dashboard", options);
			if (response.status === 401) return setState("out");
			if (response.status === 403) return setState("denied");
			if (!response.ok) throw new Error();
			setData(await response.json());
			setState("in");
		}
		load().catch(() => { if (!controller.signal.aborted) setState("error"); });
		return () => controller.abort();
	}, [version]);
	async function logout() {
		try {
			const response = await fetch("/api/auth/logout", { method: "POST" });
			if (!response.ok) throw new Error();
			location.replace("/");
		} catch { setState("error"); }
	}
	return <main className="mx-auto w-full max-w-5xl px-5 py-8 md:py-16">
		<header className="mb-6 flex items-center justify-between gap-3">
			<h1><span aria-hidden="true">✦</span> DiscordQuest</h1>
			{["in", "empty", "denied"].includes(state) && <button onClick={logout}>Sign out</button>}
		</header>
		{state === "in" && data ? <>
			<Panels data={data} />
			<footer className="mt-5 flex items-center justify-between gap-3">
				Updated {new Date(data.asOf).toLocaleTimeString()}
				<button onClick={() => refresh(version + 1)}>↻ Refresh</button>
			</footer>
		</> : <section className="mx-auto max-w-md text-center">
			{state === "loading" && <p>Checking your session…</p>}
			{state === "out" && <>
				<h3>Adventure log</h3>
				<p>Check your character and your guild’s shared quest.</p>
				<a href="/api/auth/discord">Sign in with Discord</a>
			</>}
			{state === "empty" && <p>Use <code>/create</code> in Discord to start your first character, then reload this page.</p>}
			{state === "denied" && <p>You don’t have access to this guild. <a href="/">My dashboard</a></p>}
			{state === "error" && <p>Couldn’t reach your adventure log. <a href="">Try again</a></p>}
		</section>}
	</main>;
}

createRoot(document.getElementById("root")!).render(<App />);
