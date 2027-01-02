import { os } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { SIGNED_IN_STATE } from "./signed-in";

test.use({
	permissions: ["clipboard-read", "clipboard-write"],
	storageState: SIGNED_IN_STATE,
	viewport: { height: 1000, width: 1600 },
});

const LETTER = `Sehr geehrte Kollegen,

wir berichten über {% info "Name" /%}, {% ai %}Alter und Aufnahmegrund{% /ai %}, aus unserer Klinik.

{% section id="diagnosen" title="Diagnosen" %}
{% ai %}Diagnosen{% /ai %}
{% /section %}

{% section id="verlauf" title="Verlauf" %}
{% ai %}Verlauf{% /ai %}
{% /section %}

{% ai %}
Empfehlung an die Weiterbehandler
{% /ai %}

Mit freundlichen Grüßen`;

const BACKGROUND = "Erwin Beispiel, 68 Jahre, COPD. Kontrolle in 4 Wochen.";
// The last text also stands in the first section, so its citation must be found in its own frame.
const ANSWER = `{% section id="/1" %}68 Jahre, mit Atemnot{% /section %}
{% section id="diagnosen" %}COPD. Kontrolle in 4 Wochen{% /section %}
{% section id="verlauf" %}Rasche Besserung.{% /section %}
{% section id="/2" %}Kontrolle in 4 Wochen{% /section %}`;

/** Answers one streaming procedure from the test instead of a model. */
const mockStream = async (
	page: Page,
	path: "scribeStream" | "scribe/fillInputsStream",
	events: object[],
) => {
	const requests: Record<string, unknown>[] = [];
	const stream = os.handler(async function* answer() {
		yield* events;
	});
	const handler = new RPCHandler(
		path === "scribeStream" ? { scribeStream: stream } : { scribe: { fillInputsStream: stream } },
	);
	await page.route(`**/api/rpc/${path}`, async (route) => {
		requests.push(route.request().postDataJSON().json);
		const { response } = await handler.handle(
			new Request(route.request().url(), {
				body: route.request().postData(),
				headers: { "content-type": "application/json" },
				method: "POST",
			}),
			{ prefix: "/api/rpc" },
		);
		if (!response) {
			throw new Error("Missing mock RPC response");
		}
		await route.fulfill({
			body: await response.text(),
			headers: Object.fromEntries(response.headers),
			status: response.status,
		});
	});
	return requests;
};

test("a letter shows, fills and copies the text around its sections", async ({ page }) => {
	const created = await page.request.post("/api/rpc/templates/create", {
		data: { json: { content: LETTER, name: "Letter editor regression", visibility: "private" } },
	});
	const { json: template } = await created.json();
	const { id } = template;
	try {
		const start = ANSWER.lastIndexOf("Kontrolle in 4 Wochen");
		const generations = await mockStream(page, "scribeStream", [
			{ messageId: "letter", type: "start" },
			{ id: "text", type: "text-start" },
			{ delta: ANSWER, id: "text", type: "text-delta" },
			{ id: "text", type: "text-end" },
			{
				data: {
					citations: [{ quote: "Kontrolle in 4 Wochen", source: "mdscribe://input/background" }],
					end: start + "Kontrolle in 4 Wochen".length,
					start,
				},
				type: "data-citation",
			},
			{ finishReason: "stop", type: "finish" },
		]);
		const fills = await mockStream(page, "scribe/fillInputsStream", [
			{ ocrResults: [], stage: "complete", suggestions: { Name: { value: "Erwin Beispiel" } } },
		]);

		await page.goto(`/aiscribe/${id}`);
		await expect(page.getByText("Mit freundlichen Grüßen").first()).toBeVisible();
		await expect(page.getByText("Freitext 1")).toHaveCount(0);
		await page.getByRole("textbox", { name: "Hintergrundinformationen" }).fill(BACKGROUND);
		await page.getByRole("button", { name: "Brief generieren" }).first().click();

		// One click writes the texts and fills the fields of the fixed text.
		await expect(page.getByRole("textbox", { exact: true, name: "Name" })).toHaveValue(
			"Erwin Beispiel",
		);
		const accept = page.getByRole("button", { name: "Alle akzeptieren" });
		await expect(accept).toHaveCount(4);
		expect(generations).toHaveLength(1);
		expect(fills).toHaveLength(1);
		for (let left = 4; left > 0; left -= 1) {
			await accept.first().click();
			await expect(accept).toHaveCount(left - 1);
		}
		// Only the closing text is cited, not the same words in the first section.
		await expect(page.locator('#section-diagnosen [class*="decoration-dotted"]')).toHaveCount(0);
		await expect(page.locator('[id="section-/2"] [class*="decoration-dotted"]').first()).toHaveText(
			"Kontrolle in 4 Wochen",
		);

		await page.getByRole("button", { name: "Brief kopieren" }).click();
		// Copying is asynchronous, so the clipboard is read until it holds the letter.
		const copied = () => page.evaluate(() => navigator.clipboard.readText());
		await expect.poll(async () => {
			const text = await copied();
			return text.replaceAll(/\s*\n\s*/gu, "\n").trim();
		}).toBe(`Sehr geehrte Kollegen,
wir berichten über Erwin Beispiel, 68 Jahre, mit Atemnot, aus unserer Klinik.
Diagnosen
COPD. Kontrolle in 4 Wochen
Verlauf
Rasche Besserung.
Kontrolle in 4 Wochen
Mit freundlichen Grüßen`);
	} finally {
		await page.request.post("/api/rpc/templates/delete", { data: { json: { id } } });
	}
});
