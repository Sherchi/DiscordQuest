import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
	const [state, setState] = useState<"loading" | "in" | "out" | "error">("loading");
	useEffect(() => {
		fetch("/api/me").then(response => setState(response.ok ? "in" : response.status === 401 ? "out" : "error"))
			.catch(() => setState("error"));
	}, []);
	async function logout() {
		try {
			const response = await fetch("/api/auth/logout", { method: "POST" });
			setState(response.ok ? "out" : "error");
		} catch { setState("error"); }
	}
	return <main>
		<h1>DiscordQuest</h1>
		{state === "loading" && <p>Checking your session…</p>}
		{state === "out" && <a href="/api/auth/discord">Sign in with Discord</a>}
		{state === "in" && <button onClick={logout}>Sign out</button>}
		{state === "error" && <p>Session unavailable. <a href="/">Retry</a></p>}
	</main>;
}

createRoot(document.getElementById("root")!).render(<App />);
