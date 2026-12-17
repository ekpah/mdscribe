import { expect, test } from "@playwright/test";

import { SIGNED_IN_STATE } from "./signed-in";

test.use({ storageState: SIGNED_IN_STATE });

test.describe("BYOK settings", () => {
	test("authenticated users can open the write-only KI access dashboard", async ({ page }) => {
		await page.goto("/profile/ai-access");
		await expect(page.getByRole("heading", { name: "KI-Zugang" })).toBeVisible();
		await expect(
			page.getByText(
				"Verwalte eigene API-Schlüssel für die vom Administrator freigeschalteten KI-Verbindungen.",
			),
		).toBeVisible();
		await expect(page.getByRole("link", { exact: true, name: "KI-Zugang" })).toBeVisible();
	});
});
