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
const isCI = !!process.env.CI;

export default defineConfig({
	forbidOnly: isCI,
	fullyParallel: true,
	projects: [
		{ name: "setup", testMatch: "auth.setup.ts" },
		{
			dependencies: ["setup"],
			name: "chromium",
			testMatch: "**/*.e2e.ts",
			use: { ...devices["Desktop Chrome"] },
		},
	],
	reporter: [["list"], ["html", { open: "never" }]],
	retries: isCI ? 1 : 0,
	testDir: "./__tests__/e2e",
	use: {
		baseURL: playwrightBaseURL,
		// Locally, keep evidence of every run: a final screenshot and a video per
		// test. CI keeps them only for failures, to stay fast and small.
		screenshot: isCI ? "only-on-failure" : "on",
		trace: "retain-on-failure",
		video: isCI ? "retain-on-failure" : "on",
	},
	webServer: externalBaseURL
		? undefined
		: {
				command: `bun --bun next dev -p ${playwrightPort}`,
				reuseExistingServer: !isCI,
				timeout: 120 * 1000,
				url: playwrightBaseURL,
			},
	workers: isCI ? 2 : undefined,
});
