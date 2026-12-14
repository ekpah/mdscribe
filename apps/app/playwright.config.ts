import { defineConfig, devices } from "@playwright/test";

/**
 * See https://playwright.dev/docs/test-configuration.
 *
 * With PLAYWRIGHT_BASE_URL set (as `.agents/e2e` does for the orb preview),
 * tests run against that running app and no dev server is started.
 */
const playwrightPort = process.env.PLAYWRIGHT_PORT ?? "3000";
const externalBaseURL = process.env.PLAYWRIGHT_BASE_URL;
const playwrightBaseURL = externalBaseURL ?? `http://localhost:${playwrightPort}`;

export default defineConfig({
	forbidOnly: !!process.env.CI,
	fullyParallel: true,
	projects: [
		{
			name: "chromium",
			use: { ...devices["Desktop Chrome"] },
		},
	],
	reporter: [["list"], ["html", { open: "never" }]],
	retries: process.env.CI ? 2 : 0,
	testDir: "./__tests__/e2e",
	testMatch: "**/*.e2e.ts",
	use: {
		baseURL: playwrightBaseURL,
		// Keep evidence of every run: a final screenshot and a video per test.
		screenshot: "on",
		trace: "retain-on-failure",
		video: "on",
	},
	webServer: externalBaseURL
		? undefined
		: {
				command: `bun --bun next dev -p ${playwrightPort}`,
				reuseExistingServer: !process.env.CI,
				timeout: 120 * 1000,
				url: playwrightBaseURL,
			},
	workers: process.env.CI ? 1 : undefined,
});
