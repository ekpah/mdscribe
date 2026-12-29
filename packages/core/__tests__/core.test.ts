import { afterAll, describe, expect, test } from "bun:test";

import { markdocMd } from "markdoc-md/config";
import { z } from "zod";

import { applyEvent, fillableTags, letterPieces, shownValues } from "../case";
import type { FillEvent, TagValues, Value } from "../case";
import { fill } from "../fill";
import {
	ConfigError,
	parseConfig,
	parseExchange,
	pluginSettings,
	resolveModel,
	serializeTemplate,
} from "../index";
import { letterParts } from "../sections";
import { createTemplateStore, migrateCore, openSqlite } from "../store";
import type { CoreTables } from "../store";
import { ai as aiTag } from "../tags";

const templateLanguage = markdocMd({ tags: [aiTag] });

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

describe("letter", () => {
	test("cuts a letter into its sections and the fixed text around them, in reading order", () => {
		expect(
			letterParts(
				'Musterstadt, {% info "datum" /%}\n\n{% section id="dx" title="Diagnosen" %}\n{% info "dx" /%}\n{% /section %}\n\n{% section id="werte" title="Werte über 50% {Soll}" type="aside" %}{% info "fev1" /%}{% /section %}\n\n\n{% section #proc %}Text{% /section %}\nMit freundlichen Grüßen',
			),
		).toEqual([
			{ content: 'Musterstadt, {% info "datum" /%}' },
			{ content: '{% info "dx" /%}', id: "dx", title: "Diagnosen" },
			{ aside: true, content: '{% info "fev1" /%}', id: "werte", title: "Werte über 50% {Soll}" },
			{ content: "Text", id: "proc", title: "proc" },
			{ content: "Mit freundlichen Grüßen" },
		]);
		expect(letterParts("Nur Text")).toEqual([{ content: "Nur Text" }]);
	});

	test("writes each ai tag where it stands, named like fill names it, inline when it shares its line", () => {
		const pieces = letterPieces(
			'Davor {% ai %}eins{% /ai %}\n\n{% section id="b" title="B" %}\n{% ai %}\nzwei\n{% /ai %}\n\nBegleitung: {% switch "x" %}{% case "ja" %}ja, {% ai %}drei{% /ai %}{% /case %}{% case "nein" %}nein{% /case %}{% /switch %} danach\n{% /section %}',
		);
		expect(pieces.map((piece) => piece.markdoc)).toEqual([
			'Davor {% ai name="/1" inline=true /%}',
			'{% ai name="b/1" /%}\n\nBegleitung: {% switch "x" %}{% case "ja" %}ja, {% ai name="b/2" inline=true /%}{% /case %}{% case "nein" %}nein{% /case %}{% /switch %} danach',
		]);
		expect(
			pieces.flatMap((piece) =>
				piece.segments.flatMap((segment) => ("name" in segment ? [segment.name] : [])),
			),
		).toEqual(["/1", "b/1", "b/2"]);
	});
});

const LETTER = `Musterstadt, {% info "datum" type="date" /%}

{% ai %}Einleitung mit Anrede{% /ai %}

{% section id="dx" title="Diagnosen" %}
COPD GOLD {% info "gold" type="number" /%}, Gruppe {% switch "gruppe" %}{% case "A" %}A{% /case %}{% case "E" %}E{% /case %}{% /switch %}
{% /section %}

{% section id="lufu" title="Lungenfunktion" %}
FEV1 {% info "fev1" type="number" unit="l" /%} ({% calc primary="prozent" formula="[fev1] / [soll] * 100" round=0 /%} % Soll)
{% /section %}

{% section id="verlauf" title="Verlauf" %}
{% ai %}Verlauf, erwähne {% info "crp" /%} nicht{% /ai %}

Medikation:

{% ai %}Entlassmedikation{% /ai %}
{% /section %}

{% ai %}Gruß{% /ai %}`;

describe("fillable tags", () => {
	test("names ai tags by position, fields by name, and gives a calculation's numbers to its section", () => {
		expect(fillableTags(LETTER, templateLanguage)).toEqual([
			expect.objectContaining({ kind: "field", name: "datum", sections: [], type: "date" }),
			expect.objectContaining({ kind: "field", name: "gold", sections: ["dx"] }),
			expect.objectContaining({ name: "gruppe", options: ["A", "E"], type: "enum" }),
			expect.objectContaining({ name: "fev1", sections: ["lufu"], unit: "l" }),
			// Only the formula names `soll`; it is a number the section's calculation needs.
			expect.objectContaining({
				kind: "field",
				name: "soll",
				sections: ["lufu"],
				type: "number",
			}),
			{ instruction: "Einleitung mit Anrede", kind: "ai", name: "/1", sections: [] },
			{
				instruction: 'Verlauf, erwähne {% info "crp" /%} nicht',
				kind: "ai",
				name: "verlauf/1",
				sections: ["verlauf"],
			},
			{ instruction: "Entlassmedikation", kind: "ai", name: "verlauf/2", sections: ["verlauf"] },
			// Outside sections, ai tags count across the whole letter.
			{ instruction: "Gruß", kind: "ai", name: "/2", sections: [] },
		]);
	});

	test("leaves out lists and the fields of their entries, which are not filled yet", () => {
		const template =
			'{% info "name" /%}\n\n{% section id="med" title="Medikation" %}\n{% list "medikamente" %}{% info "wirkstoff" /%} {% info "dosis" type="number" /%}{% /list %}\n{% /section %}';
		expect(fillableTags(template, templateLanguage).map(({ name }) => name)).toEqual(["name"]);
	});
});

const run = (values: TagValues, event: FillEvent) =>
	applyEvent({ background: "", values }, event).values;
const ai = (values: Record<string, Value>, tags: string[], emptied: string[] = []): FillEvent => ({
	emptied,
	origin: "ai",
	tags,
	type: "values",
	values,
});

const collect = async (events: AsyncGenerator<FillEvent, void>) => {
	const list: FillEvent[] = [];
	for await (const event of events) {
		list.push(event);
	}
	return list;
};

describe("case", () => {
	test("shows manual before AI before source, and offers the AI value that a typed one hides", () => {
		expect(
			shownValues({
				a: { ai: 2, manual: 1, source: 3 },
				b: { ai: 2, source: 3 },
				c: { source: 3 },
				d: { ai: 2, manual: "" },
				e: { ai: 2, manual: 2 },
				f: {},
			}),
		).toEqual({
			a: { origin: "manual", suggestion: { value: 2 }, value: 1 },
			b: { origin: "ai", value: 2 },
			c: { origin: "source", value: 3 },
			d: { origin: "manual", suggestion: { value: 2 }, value: "" },
			e: { origin: "manual", value: 2 },
		});
	});

	test("a new AI run replaces old AI values, keeps a confirmed source and refills emptied tags", () => {
		const values = run(
			{
				emptied: { ai: "alt", manual: "" },
				kept: { ai: "alt", manual: "" },
				gold: { ai: 2, source: 3 },
				gone: { ai: "alt" },
				typed: { manual: "von Hand" },
				untouched: { ai: "bleibt" },
			},
			ai(
				{ emptied: "neu", gold: 3, typed: "KI" },
				["emptied", "kept", "gold", "gone", "typed"],
				["emptied", "kept"],
			),
		);
		expect(values).toEqual({
			emptied: { ai: "neu" },
			// Emptied by hand and not found again: stays empty.
			kept: { manual: "" },
			// The AI agrees with the source, so the value stays a source value.
			gold: { source: 3 },
			gone: {},
			typed: { ai: "KI", manual: "von Hand" },
			untouched: { ai: "bleibt" },
		});
		expect(shownValues(values).typed).toEqual({
			origin: "manual",
			suggestion: { value: "KI" },
			value: "von Hand",
		});
	});
});

const chunk = (delta: object) =>
	`data: ${JSON.stringify({ choices: [{ delta, finish_reason: null, index: 0 }], created: 0, id: "c", model: "medgemma-2", object: "chat.completion.chunk" })}\n\n`;

describe("fill", () => {
	interface Sent {
		messages: { content: string; role: string }[];
		stream?: boolean;
	}
	const requests: Sent[] = [];
	let valuesStatus = 200;
	const VALUES = `\`\`\`json\n${JSON.stringify({
		suggestions: [
			{ field: "fev1", value: "1,25" },
			{ field: "soll", value: 2.8 },
			{ field: "datum", value: "2026-12-13" },
			{ field: "gruppe", value: "B" },
			{ field: "prozent", value: 99 },
			{ field: "unbekannt", value: "x" },
		],
	})}\n\`\`\``;
	// Frames split mid-tag, as a stream delivers them; "/2" is never written.
	const TEXTS = [
		'{% ai id="/1" %}Sehr geehrte',
		' Kollegen,{% /ai %}{% ai id="verlauf/1" %}Rasche Besserung.{% /a',
		'i %}{% ai id="verlauf/2" %}Tiotropium{% /ai %}',
	];
	const server = Bun.serve({
		fetch: async (request) => {
			const body = (await request.json()) as Sent;
			requests.push(body);
			if (!body.stream) {
				return valuesStatus === 200
					? Response.json({
							choices: [
								{
									finish_reason: "stop",
									index: 0,
									message: { content: VALUES, role: "assistant" },
								},
							],
							created: 0,
							id: "c",
							model: "medgemma-2",
							object: "chat.completion",
						})
					: new Response("kaputt", { status: valuesStatus });
			}
			const done = `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop", index: 0 }], created: 0, id: "c", model: "medgemma-2", object: "chat.completion.chunk" })}\n\n`;
			return new Response(
				[...TEXTS.map((content) => chunk({ content })), done, "data: [DONE]\n\n"].join(""),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
		port: 0,
	});
	afterAll(() => server.stop(true));
	const config = parseConfig({
		...baseConfig,
		providers: {
			klinik: { ...baseConfig.providers.klinik, baseURL: `http://127.0.0.1:${server.port}/v1` },
		},
	});
	const model = resolveModel(config, config.model, { KLINIK_KEY: "test-key" });
	const template = { content: LETTER, examples: [], information: "", title: "COPD" };

	test("fills fields as checked values and streams ai texts, never the fixed text", async () => {
		requests.length = 0;
		valuesStatus = 200;
		const events = await collect(
			fill({
				case: { background: "COPD, CRP 48", values: { gold: { manual: "" } } },
				model,
				parts: [
					{ context: "<datei_kontext>Hb 9</datei_kontext>", pluginId: "documents", system: "DOC" },
					{ context: " ", pluginId: "audio", system: "AUDIO" },
				],
				template,
				templateLanguage,
				todaysDate: "14.12.2026",
			}),
		);
		const values = events.find((event) => event.type === "values" && event.tags.includes("fev1"));
		expect(values).toEqual({
			emptied: ["gold"],
			origin: "ai",
			tags: ["datum", "gold", "gruppe", "fev1", "soll"],
			type: "values",
			// "1,25" becomes a number, the date German; an option the switch lacks, a computed
			// value and an unknown field are dropped.
			values: { datum: "13.12.2026", fev1: 1.25, soll: 2.8 },
		});
		const streamed: Record<string, string> = {};
		for (const event of events) {
			if (event.type === "delta") {
				streamed[event.tag] = (streamed[event.tag] ?? "") + event.text;
			}
		}
		const texts = {
			"/1": "Sehr geehrte Kollegen,",
			"verlauf/1": "Rasche Besserung.",
			"verlauf/2": "Tiotropium",
		};
		expect(streamed).toEqual(texts);
		expect(events).toContainEqual({
			emptied: ["gold"],
			origin: "ai",
			tags: Object.keys(texts),
			type: "values",
			values: texts,
		});
		expect(events).toContainEqual({ message: expect.any(String), tags: ["/2"], type: "error" });

		const textRequest = requests.find((request) => request.stream);
		const [system, user] = textRequest?.messages.map((message) => message.content) ?? [];
		expect(system).toContain("DOC");
		expect(system).not.toContain("AUDIO");
		expect(user).toContain('{% ai id="verlauf/2" %}Entlassmedikation{% /ai %}');
		expect(user).toContain('<kontext id="background">\nCOPD, CRP 48\n</kontext>');
		expect(user).toContain("<datei_kontext>Hb 9</datei_kontext>");
		expect(user).toContain("14.12.2026");
	});

	test("fills only the named tags, and a failed call still lets the other arrive", async () => {
		requests.length = 0;
		const only = await collect(
			fill({
				case: { background: "x", values: {} },
				model,
				only: ["verlauf/1"],
				template,
				templateLanguage,
			}),
		);
		expect(requests.filter((request) => !request.stream)).toHaveLength(0);
		expect(only.at(-1)).toMatchObject({
			tags: ["verlauf/1"],
			values: { "verlauf/1": "Rasche Besserung." },
		});
		expect(() =>
			fill({
				case: { background: "", values: {} },
				model,
				only: ["nix"],
				template,
				templateLanguage,
			}),
		).toThrow("nix");

		valuesStatus = 400;
		const events = await collect(
			fill({
				case: { background: "x", values: {} },
				model,
				only: ["fev1", "/1"],
				template,
				templateLanguage,
			}),
		);
		expect(events).toContainEqual({ message: expect.any(String), tags: ["fev1"], type: "error" });
		expect(events).toContainEqual(expect.objectContaining({ tags: ["/1"], type: "values" }));
	});
});
