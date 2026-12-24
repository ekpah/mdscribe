import { afterAll, describe, expect, test } from "bun:test";

import { z } from "zod";

import {
	ConfigError,
	composeDraftPrompt,
	splitSectionOutput,
	templateSections,
	draft,
	parseConfig,
	parseExchange,
	pluginSettings,
	resolveModel,
	serializeTemplate,
} from "../index";
import { letterParts } from "../sections";
import { createTemplateStore, migrateCore, openSqlite } from "../store";
import type { CoreTables } from "../store";

const baseConfig = {
	model: "klinik/medgemma-2",
	providers: {
		klinik: {
			apiKeyEnv: "KLINIK_KEY",
			baseURL: "http://127.0.0.1:1/v1",
			type: "openai-compatible",
		},
	},
};

const documents = {
	id: "documents",
	settings: z.object({ maxPages: z.number().int().positive().default(40) }).strict(),
};

describe("config", () => {
	test("fills plugin defaults and keeps provider and model", () => {
		const config = parseConfig(baseConfig, [documents]);
		expect(pluginSettings(config, documents)).toEqual({ maxPages: 40 });
		expect(config.model).toBe("klinik/medgemma-2");
	});

	test("rejects a model whose provider is missing", () => {
		expect(() => parseConfig({ ...baseConfig, model: "other/x" })).toThrow(
			'provider "other" is not in "providers"',
		);
	});

	test("rejects unknown plugins and bad plugin settings with their path", () => {
		expect(() => parseConfig({ ...baseConfig, plugins: { documnets: {} } }, [documents])).toThrow(
			"plugins.documnets: unknown plugin",
		);
		expect(() =>
			parseConfig({ ...baseConfig, plugins: { documents: { maxPages: 0 } } }, [documents]),
		).toThrow("plugins.documents.maxPages");
	});

	test("rejects a key written into the file", () => {
		const withKey = {
			...baseConfig,
			providers: { klinik: { ...baseConfig.providers.klinik, apiKey: "secret" } },
		};
		expect(() => parseConfig(withKey)).toThrow(ConfigError);
	});

	test("needs the key's environment variable when the provider names one", () => {
		const config = parseConfig(baseConfig);
		expect(() => resolveModel(config, config.model, {})).toThrow("KLINIK_KEY is not set");
		expect(resolveModel(config, config.model, { KLINIK_KEY: "k" })).toBeDefined();
	});
});

describe("template store", () => {
	const db = openSqlite<CoreTables>(":memory:");
	const store = createTemplateStore(db);
	afterAll(() => db.destroy());

	test("creates, lists, updates and removes templates after migrating twice", async () => {
		await migrateCore(db);
		await migrateCore(db);
		const brief = await store.create({
			content: '# Brief\n\n{% info "diagnose" /%}',
			examples: ["Beispiel 1", "Beispiel 2"],
			information: "Kurz halten.",
			title: "  Zuweisung ",
		});
		await store.create({ content: "x", examples: [], information: "", title: "Ärztebrief" });
		await store.create({ content: "x", examples: [], information: "", title: "Befund" });

		// German order, not insertion order and not SQLite's byte order (Ä after Z).
		const listed = await store.list();
		const titles = listed.map((entry) => entry.title);
		expect(titles).toEqual(["Ärztebrief", "Befund", "Zuweisung"]);
		expect(await store.get(brief.id)).toMatchObject({
			examples: ["Beispiel 1", "Beispiel 2"],
			title: "Zuweisung",
		});

		const changed = await store.update(brief.id, { ...brief, examples: [], title: "Entlassbrief" });
		expect(changed?.title).toBe("Entlassbrief");
		const reread = await store.get(brief.id);
		expect(reread?.examples).toEqual([]);
		expect(await store.update("missing", brief)).toBeNull();

		expect(await store.remove(brief.id)).toBe(true);
		expect(await store.remove(brief.id)).toBe(false);
		expect(await store.get(brief.id)).toBeNull();
	});
});

describe("exchange format", () => {
	test("round-trips a template with blank lines and separators", () => {
		const template = {
			content: "## Befund\n\n---\n\ntext  ",
			examples: ["A"],
			information: "Hinweis",
			title: 'Titel: "Brief"',
		};
		const [entry] = parseExchange(serializeTemplate(template)).entries;
		expect(entry).toEqual({ ok: true, template });
	});
});

describe("draft prompt", () => {
	const template = {
		content:
			'Diagnose: {% info "dx" /%}\n\n{% section id="g" type="aside" %}Grafik{% /section %}\n\nEnde',
		examples: [],
		information: "",
		title: "Kurzbrief",
	};

	test("renders the background like AI Scribe and leaves it out when empty", () => {
		const { instructions, prompt } = composeDraftPrompt({
			patient: {
				background: "Z. n. Bypass 2019",
				sections: { text: "Belastungsdyspnoe seit 3 Tagen" },
			},
			template,
		});
		expect(prompt).toContain("<entwurf>\nBelastungsdyspnoe seit 3 Tagen\n</entwurf>");
		expect(prompt).toContain('<kontext id="background">\nZ. n. Bypass 2019\n</kontext>');
		expect(prompt).not.toContain("<notizen");
		expect(instructions).toContain("<kontext> enthält Hintergrundinformationen");
		const empty = composeDraftPrompt({ patient: { background: " " }, template });
		expect(empty.prompt).not.toContain("<kontext");
	});

	test("treats what is written in the document like prod: a draft, or sections of a letter", () => {
		const letter = {
			content:
				'{% section id="dx" title="Diagnosen" %}{% info "dx" /%}{% /section %}\n{% section type="aside" id="g" %}Grafik{% /section %}\n{% section id="proc" title="Procedere" %}Text{% /section %}',
			examples: [],
			information: "",
			title: "Brief",
		};
		expect(templateSections(letter.content)).toEqual([
			{ content: '{% info "dx" /%}', id: "dx", title: "Diagnosen" },
			{ content: "Text", id: "proc", title: "Procedere" },
		]);
		const sectioned = composeDraftPrompt({
			patient: { sections: { dx: "Pneumonie re.", proc: "" } },
			targetSectionId: "proc",
			template: letter,
		});
		expect(sectioned.prompt).toContain(
			'<dokument>\n{% section id="dx" title="Diagnosen" %}\nPneumonie re.\n{% /section %}\n</dokument>',
		);
		expect(sectioned.prompt).toContain("ausschließlich den Abschnitt „Procedere“");
		expect(sectioned.prompt).not.toContain("<entwurf>");
		expect(sectioned.instructions).toContain("außer den {% section %}-Rahmen");
		expect(sectioned.prompt).not.toContain("Schreiben Sie alle Abschnitte");

		// The whole letter: every section is written, each from what it already holds.
		const whole = composeDraftPrompt({
			patient: { sections: { dx: "Pneumonie re." } },
			template: letter,
		});
		expect(whole.prompt).toContain("Schreiben Sie alle Abschnitte");
		expect(whole.prompt).not.toContain("ausschließlich den Abschnitt");
		expect(composeDraftPrompt({ patient: {}, template: letter }).prompt).not.toContain("<aufgabe>");

		const single = composeDraftPrompt({
			patient: { sections: { text: "Pneumonie, Amp/Sulb" } },
			targetSectionId: "text",
			template,
		});
		expect(single.prompt).toContain("<entwurf>\nPneumonie, Amp/Sulb\n</entwurf>");
		expect(single.prompt).not.toContain("<dokument>");
		expect(single.instructions).toContain("niemals Markdoc-Syntax");

		// A streaming answer: the open last section grows, its half-written closing tag is held back.
		expect(
			splitSectionOutput(
				'{% section id="dx" %}Pneumonie{% /section %}{% section id="proc" %}Amp{% /sec',
			),
		).toEqual({ dx: "Pneumonie", proc: "Amp" });
	});

	test("cuts a letter into its sections and the fixed text around them, in reading order", () => {
		expect(
			letterParts(
				'Musterstadt, {% info "datum" /%}\n\n{% section id="dx" title="Diagnosen" %}\n{% info "dx" /%}\n{% /section %}\n\n\n{% section #proc %}Text{% /section %}\nMit freundlichen Grüßen',
			),
		).toEqual([
			{ content: 'Musterstadt, {% info "datum" /%}' },
			{ content: '{% info "dx" /%}', id: "dx", title: "Diagnosen" },
			{ content: "Text", id: "proc", title: "proc" },
			{ content: "Mit freundlichen Grüßen" },
		]);
		expect(letterParts("Nur Text")).toEqual([{ content: "Nur Text" }]);
	});

	test("adds a plugin's instructions only when it brings context", () => {
		const { instructions: system, prompt: user } = composeDraftPrompt({
			parts: [
				{
					context: '<datei_kontext>[{"index":1,"name":"a.pdf","text":"Hb 9,1"}]</datei_kontext>',
					pluginId: "documents",
					system: "DOC RULES",
				},
				{ context: "  ", pluginId: "audio", system: "AUDIO RULES" },
			],
			patient: { sections: { text: "Pat. mit Anämie" } },
			template,
			todaysDate: "14.12.2026",
		});
		expect(system).toContain("DOC RULES");
		expect(system).not.toContain("AUDIO RULES");
		expect(user).toContain("<entwurf>\nPat. mit Anämie\n</entwurf>");
		expect(user).toContain(
			'<datei_kontext>[{"index":1,"name":"a.pdf","text":"Hb 9,1"}]</datei_kontext>',
		);
		expect(user).toContain("14.12.2026");
		// Asides are never sent to the model.
		expect(user).not.toContain("Grafik");
		expect(user).toContain("Ende");
	});
});

const chunk = (delta: object) =>
	`data: ${JSON.stringify({ choices: [{ delta, finish_reason: null, index: 0 }], created: 0, id: "c", model: "medgemma-2", object: "chat.completion.chunk" })}\n\n`;

describe("draft", () => {
	const requests: unknown[] = [];
	const server = Bun.serve({
		fetch: async (request) => {
			requests.push({ auth: request.headers.get("authorization"), body: await request.json() });
			const body = [
				chunk({ content: "Diagnose: ", role: "assistant" }),
				chunk({ content: "Anämie" }),
				`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop", index: 0 }], created: 0, id: "c", model: "medgemma-2", object: "chat.completion.chunk", usage: { completion_tokens: 4, prompt_tokens: 120, total_tokens: 124 } })}\n\n`,
				"data: [DONE]\n\n",
			].join("");
			return new Response(body, { headers: { "content-type": "text/event-stream" } });
		},
		port: 0,
	});
	afterAll(() => server.stop(true));

	test("streams the model's text from a configured provider and reports usage", async () => {
		const config = parseConfig({
			...baseConfig,
			providers: {
				klinik: { ...baseConfig.providers.klinik, baseURL: `http://127.0.0.1:${server.port}/v1` },
			},
		});
		const usage: unknown[] = [];
		const result = draft({
			model: resolveModel(config, config.model, { KLINIK_KEY: "test-key" }),
			onUsage: (value) => {
				usage.push(value);
			},
			patient: { sections: { text: "Hb 9" } },
			template: { content: "Diagnose:", examples: [], information: "", title: "T" },
		});
		let text = "";
		for await (const delta of result.textStream) {
			text += delta;
		}
		expect(text).toBe("Diagnose: Anämie");
		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({
			auth: "Bearer test-key",
			body: {
				messages: [
					{ content: expect.stringContaining("<system_role>"), role: "system" },
					{ content: expect.stringContaining("<entwurf>\nHb 9\n"), role: "user" },
				],
				model: "medgemma-2",
			},
		});
		await result.totalUsage;
		expect(usage).toEqual([expect.objectContaining({ inputTokens: 120, outputTokens: 4 })]);
	});
});
