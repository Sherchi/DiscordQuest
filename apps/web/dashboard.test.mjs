import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("sign in, view progress, refresh and sign out on desktop and mobile", async t => {
	const server = await preview({ preview: { port: 0, host: "127.0.0.1" } });
	t.after(() => server.close());
	const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || (process.platform === "win32" ? "msedge" : "chrome") });
	t.after(() => browser.close());
	for (const width of [1280, 375]) {
		const page = await browser.newPage({ viewport: { width, height: 800 } });
		page.setDefaultTimeout(5000);
		let signedIn = false;
		let progress = 30;
		let revoked = false;
		const bar = { position: 7, max: 20 };
		await page.route("**/api/**", async route => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/api/auth/discord") {
				signedIn = true;
				return route.fulfill({ status: 302, headers: { location: "/" } });
			}
			if (path === "/api/auth/logout") {
				signedIn = false;
				return route.fulfill({ status: 204 });
			}
			if (!signedIn) return route.fulfill({ status: 401 });
			if (path === "/api/me/servers") return route.fulfill({ json: {
				userId: "test",
				servers: [
					{ id: "123456789012345678", name: "Adventurers", character: { name: "Mira", level: 4 } },
					{ id: "234567890123456789", name: "Explorers", character: null },
				],
				invites: [{ id: "345678901234567890", name: "New realm", url: "https://discord.com/oauth2/authorize?guild_id=345678901234567890" }],
			} });
			const visitor = path.includes("234567890123456789");
			assert.ok(path.endsWith("/dashboard/stream"));
			if (revoked) return route.fulfill({ contentType: "text/event-stream", body: "event: revoked\ndata: denied\n\n" });
			const snapshot = {
				asOf: Date.now(), intervalMs: 2000,
				character: visitor ? null : { name: "Mira", race: "Elf", className: "Mage", level: 4, contribution: 8,
					stats: { STR: 9, CON: 11, DEX: 8, INT: 15, WIS: 12, CHA: 10, "HP Max": 60, "MP Max": 80 },
					equipment: [["Helm", "Blue cap"]], spells: [["Mist", "II"]],
					inventory: [["Pear", 2]], load: bar, gold: 75, story: "The crossing", storyProgress: bar,
					completedQuests: ["Find a pearl"], rate: 2, rank: 2, share: 25,
					experience: bar, task: { position: 0, max: 10000 }, activity: "Returning home", quest: "Find a map", questProgress: bar },
				guild: { name: visitor ? "Guild of Explorers" : "Guild of Adventurers", level: 3, members: visitor ? 0 : 2, completed: 4, rate: visitor ? 0 : 8,
					rankings: visitor ? [] : ["Rae", "Mira"].map((userName, i) => ({
						userName, userLevel: 4, userRace: "Elf", userClass: "Mage", rank: i + 1, contribution: i ? 8 : 24,
					})), upgrades: [{ name: "Workshop", level: 1 }], surplus: 0,
					project: visitor ? null : { name: "Workshop", level: 2, progress: 20, target: 80 },
					total: 44, quest: { name: "Search the tower", progress, target: 100 } },
			};
			return route.fulfill({ contentType: "text/event-stream", body: "retry: 500\ndata: " + JSON.stringify(snapshot) + "\n\n" });
		});
		await page.goto(server.resolvedUrls.local[0]);
		await page.getByText("Sign in with Discord").click();
		await page.getByText("Mira · Level 4").waitFor();
		assert.match(await page.getByRole("link", { name: /New realm/ }).getAttribute("href"), /guild_id=345678901234567890/);
		await page.getByRole("button", { name: /Explorers/ }).click();
		await page.getByText("/create").waitFor();
		await page.getByText("No characters yet.").waitFor();
		await page.getByText("Waiting for contributing characters").waitFor();
		await page.getByText("Guild of Explorers").waitFor();
		assert.equal(await page.getByRole("link", { name: /Open server/ }).getAttribute("href"), "https://discord.com/channels/234567890123456789");
		await page.goto(server.resolvedUrls.local[0]);
		await page.getByText("Guild of Explorers").waitFor();
		await page.getByLabel("Server", { exact: true }).selectOption("123456789012345678");
		await page.getByRole("heading", { name: "Mira" }).waitFor();
		for (const text of ["Blue cap", "Mist", "Pear", "The crossing", "25%", "#1 · Rae", "Workshop → rank 2", "8.75 hr"]) {
			await page.getByText(text).filter({ visible: true }).first().waitFor();
		}
		await page.getByText("Search the tower").waitFor();
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
		await page.waitForFunction(() => document.querySelector('progress[aria-label="Task (ms)"]')?.value > 0);
		const layout = await page.evaluate(() => {
			const [character, guild] = document.querySelectorAll(".panels section");
			character.scrollTop = 50;
			const independent = character.scrollTop === 50 && guild.scrollTop === 0;
			character.scrollTop = 0;
			guild.scrollTop = 50;
			const bothScroll = independent && guild.scrollTop === 50 && character.scrollTop === 0;
			guild.scrollTop = 0;
			return {
				bothScroll, stacked: guild.getBoundingClientRect().top >= character.getBoundingClientRect().bottom,
				pageScroll: document.documentElement.scrollHeight > innerHeight,
			};
		});
		assert.deepEqual(layout, { bothScroll: width >= 768, stacked: width < 768, pageScroll: width < 768 });
		await page.getByLabel("Theme").selectOption("Orchid");
		await page.getByLabel("Wallpaper").selectOption("Dusk");
		assert.equal(await page.locator("main").getAttribute("data-theme"), "Orchid");
		assert.equal(await page.locator("main").getAttribute("data-wallpaper"), "Dusk");
		await page.getByLabel("Theme").selectOption("Midnight");
		await page.getByLabel("Wallpaper").selectOption("Aurora");
		await page.reload();
		await page.getByRole("heading", { name: "Mira" }).waitFor();
		assert.equal(await page.getByLabel("Theme").inputValue(), "Midnight");
		assert.equal(await page.getByLabel("Wallpaper").inputValue(), "Aurora");
		assert.equal(await page.locator("main").getAttribute("data-theme"), "Midnight");
		assert.equal(await page.locator("main").getAttribute("data-wallpaper"), "Aurora");
		progress = 40;
		await page.getByText("40 / 100").waitFor();
		progress = 50;
		await page.getByText("Refresh").click();
		await page.getByText("50 / 100").waitFor();
		revoked = true;
		await page.getByText(/don’t have access/).waitFor();
		assert.equal(await page.getByText("Mira").count(), 0);
		await page.getByRole("link", { name: "All servers" }).click();
		await page.getByText("Your servers").waitFor();
		await page.getByText("Sign out").click();
		await page.getByText("Sign in with Discord").waitFor();
		await page.close();
	}
});
