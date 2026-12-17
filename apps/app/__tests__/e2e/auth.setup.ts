import { test as setup } from "@playwright/test";

import { SIGNED_IN_STATE } from "./signed-in";

// Signs the seeded account in once through the form. Specs reuse the session
// because Better Auth rejects the fourth sign-in within 10 seconds (HTTP 429).
setup("sign in the seeded account", async ({ page }) => {
	await page.goto("/sign-in");
	const signInCard = page.getByTestId("sign-in-card");
	await signInCard.getByLabel("E-Mail oder Benutzername").fill("test@test.com");
	await signInCard.getByLabel("Passwort", { exact: true }).fill("password123");
	await signInCard.getByRole("button", { name: "Anmelden" }).click();
	await page.waitForURL(/\/dashboard/);
	await page.context().storageState({ path: SIGNED_IN_STATE });
});
