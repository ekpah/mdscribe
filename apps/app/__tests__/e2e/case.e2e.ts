import { expect, test } from "@playwright/test";

import { SIGNED_IN_STATE } from "./signed-in";

test.use({ storageState: SIGNED_IN_STATE });

test("each tab has its own case, and a new case empties the letter", async ({ context, page }) => {
	// Reading the file needs an OCR provider; the case holds it either way.
	await context.route(/extractContextFile/u, (route) => route.abort());
	await page.goto("/templates");
	await page
		.getByRole("link", { name: /Rechtsherzkatheter/u })
		.first()
		.click();
	const field = page.getByRole("textbox", { exact: true, name: "Indikation" });
	const caseMenu = page.getByRole("button", { name: /Aktueller Fall: 1 Datei/u });
	const fillCase = async () => {
		await page.getByRole("button", { name: "Dateien hinzufügen" }).click();
		await page
			.locator("input[type=file]")
			.first()
			.setInputFiles({
				buffer: Buffer.from("%PDF-1.4"),
				mimeType: "application/pdf",
				name: "vorbrief.pdf",
			});
		await expect(caseMenu).toBeVisible();
		await page.keyboard.press("Escape");
		await field.fill("COPD");
		await field.blur();
	};

	await fillCase();
	const secondTab = await context.newPage();
	await secondTab.goto(page.url());
	await expect(secondTab.getByRole("textbox", { exact: true, name: "Indikation" })).toHaveValue("");
	// The earlier restore from storage ran after the first render.
	await secondTab.waitForTimeout(1500);
	await expect(secondTab.getByRole("button", { name: /Aktueller Fall/u })).toHaveCount(0);

	await caseMenu.click();
	await page.getByRole("menuitem", { name: /Neuer Fall/u }).click();
	await expect(caseMenu).toHaveCount(0);
	await expect(field).toHaveValue("");

	await fillCase();
	await page.reload();
	await expect(field).toHaveValue("");
	await page.waitForTimeout(1500);
	await expect(caseMenu).toHaveCount(0);
});
