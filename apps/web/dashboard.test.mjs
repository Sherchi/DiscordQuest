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
			if (path === "/api/me/guilds") return route.fulfill({ json: [{ id: "123456789012345678" }] });
			return route.fulfill({ json: {
				asOf: Date.now(),
				character: { name: "Mira", race: "Elf", className: "Mage", level: 4, contribution: 8,
					experience: bar, task: bar, activity: "Returning home", quest: "Find a map", questProgress: bar },
				guild: { name: "Guild of Adventurers", level: 3, members: 5, completed: 4, rate: 8,
					total: 44, quest: { name: "Search the tower", progress, target: 100 } },
			} });
		});
		await page.goto(server.resolvedUrls.local[0]);
		await page.getByText("Sign in with Discord").click();
		await page.getByText("Mira").waitFor();
		await page.getByText("Search the tower").waitFor();
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
		progress = 50;
		await page.getByText("Refresh").click();
		await page.getByText("50 / 100").waitFor();
		await page.getByText("Sign out").click();
		await page.getByText("Sign in with Discord").waitFor();
		await page.close();
	}
});
