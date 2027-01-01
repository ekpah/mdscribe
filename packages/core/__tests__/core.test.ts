import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "kysely";
import { markdocMd } from "markdoc-md/config";
import { z } from "zod";

import { applyEvent, fillableTags, letterPieces, letterVariables, shownValues } from "../case";
import type { FillEvent, TagValues, Value } from "../case";
import { parseExchange, serializeTemplate } from "../exchange";
import { ConfigError, createMdscribe, parseConfig, resolveModel, UserError } from "../index";
import type { FillRequest, Plugin } from "../index";
import { letterText } from "../letter";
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
	test("fills the defaults of listed plugins only and keeps provider and model", () => {
		const listed = parseConfig({ ...baseConfig, plugins: { documents: {} } }, [documents]);
		expect(listed.plugins).toEqual({ documents: { maxPages: 40 } });
		expect(listed.model).toBe("klinik/medgemma-2");
		const unlisted = parseConfig(baseConfig, [documents]);
		expect(unlisted.plugins).toEqual({});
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

	test("three starts at once on a new file all migrate, and a failed start changes nothing", async () => {
		const file = join(mkdtempSync(join(tmpdir(), "mdscribe-store-")), "mdscribe.db");
		const storeModule = join(import.meta.dir, "../store");
		const starts = [1, 2, 3].map(() =>
			Bun.spawn(
				[
					"bun",
					"-e",
					`import { migrateCore, openSqlite } from ${JSON.stringify(storeModule)}; await migrateCore(openSqlite(process.env.DB));`,
				],
				{ env: { ...process.env, DB: file }, stderr: "pipe" },
			),
		);
		const failed = await Promise.all(
			starts.map(async (start) =>
				(await start.exited) === 0 ? "" : await new Response(start.stderr).text(),
			),
		);
		expect(failed).toEqual(["", "", ""]);

		const shared = openSqlite<CoreTables>(file);
		const { rows } = await sql<{
			n: number;
		}>`select count(*) as n from mdscribe_core_migration`.execute(shared);
		expect(rows[0]?.n).toBe(1);
		// The host's migration fails, so its table and its part of the start are rolled back.
		const start = migrateCore(shared, async () => {
			await sql`create table host_table (id text)`.execute(shared);
			throw new Error("host migration failed");
		});
		await expect(start).rejects.toThrow("host migration failed");
		const tables = await sql<{
			name: string;
		}>`select name from sqlite_master where name = 'host_table'`.execute(shared);
		expect(tables.rows).toEqual([]);
		await shared.destroy();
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

	test("fills a list as one tag with the fields of an entry, but not its calculations", () => {
		const template =
			'{% info "name" /%}\n\n{% section id="med" title="Medikation" %}\n{% list "medikamente" %}{% info "wirkstoff" /%} {% info "dosis" type="number" unit="mg" /%} {% calc primary="tagesdosis" formula="[dosis] * 2" /%}{% /list %}\n{% /section %}';
		const tags = fillableTags(template, templateLanguage);
		expect(tags.map(({ name }) => name)).toEqual(["name", "medikamente"]);
		const list = tags.find(({ name }) => name === "medikamente");
		expect(list?.type).toBe("list");
		expect(list?.sections).toEqual(["med"]);
		expect(list?.fields?.map(({ name, type, unit }) => ({ name, type, unit }))).toEqual([
			{ name: "wirkstoff", type: "string", unit: undefined },
			{ name: "dosis", type: "number", unit: "mg" },
		]);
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

const request = (
	values: FillRequest["values"] = {},
	only?: string[],
	content = LETTER,
): FillRequest => ({
	files: {},
	background: "COPD, CRP 48",
	only,
	template: { content, examples: [], information: "", title: "COPD" },
	todaysDate: "14.12.2026",
	values,
});

describe("fill", () => {
	interface Sent {
		messages: { content: string; role: string }[];
		stream?: boolean;
	}
	const requests: Sent[] = [];
	let valuesStatus = 200;
	/** How both calls end: normally, at the model's length limit, or refused because the case is too long. */
	let ending: "stop" | "length" | "too-long" = "stop";
	const VALUES = `\`\`\`json\n${JSON.stringify({
		suggestions: [
			{ field: "fev1", value: "1,25" },
			{ field: "soll", value: 2.8 },
			{ field: "datum", value: "2026-12-13" },
			{ field: "gruppe", value: "B" },
			{ field: "prozent", value: 99 },
			{ field: "unbekannt", value: "x" },
			{
				field: "exazerbationen",
				value: [
					{ datum: "2026-03-02", schwere: "mittelschwer", therapie: "Prednisolon" },
					// Nothing here fits its field, so the entry is dropped.
					{ datum: "im Frühjahr", schwere: "leicht", therapie: null },
				],
			},
		],
	})}\n\`\`\``;
	// Frames split mid-tag, as a stream delivers them; "/2" is never written.
	const TEXTS = [
		'{% ai id="/1" %}Sehr geehrte',
		' Kollegen,{% /ai %}{% ai id="verlauf/1" %}Rasche Besserung.{% /a',
		'i %}{% ai id="verlauf/2" %}Tiotropium{% /ai %}',
	];
	const server = Bun.serve({
		fetch: async (incoming) => {
			const body = (await incoming.json()) as Sent;
			requests.push(body);
			if (ending === "too-long") {
				return Response.json(
					{ error: { message: "This model's maximum context length is 8192 tokens." } },
					{ status: 400 },
				);
			}
			if (!body.stream) {
				return valuesStatus === 200
					? Response.json({
							choices: [
								{
									finish_reason: ending,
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
			const done = `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: ending, index: 0 }], created: 0, id: "c", model: "medgemma-2", object: "chat.completion.chunk" })}\n\n`;
			// At the length limit the model stops in the middle of a text.
			const texts =
				ending === "length"
					? [TEXTS[0], ' Kollegen,{% /ai %}{% ai id="verlauf/1" %}Rasche Bes']
					: TEXTS;
			return new Response(
				[...texts.map((content) => chunk({ content })), done, "data: [DONE]\n\n"].join(""),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
		port: 0,
	});
	afterAll(() => server.stop(true));
	const directory = mkdtempSync(join(tmpdir(), "mdscribe-"));
	/** An install with the plugins `listed` names in `mdscribe.json`, in that order. */
	const install = (listed: Record<string, object>, plugins: Plugin[] = []) => {
		const path = join(directory, `${crypto.randomUUID()}.json`);
		writeFileSync(
			path,
			JSON.stringify({
				model: "klinik/medgemma-2",
				plugins: listed,
				providers: {
					klinik: { baseURL: `http://127.0.0.1:${server.port}/v1`, type: "openai-compatible" },
				},
			}),
		);
		return createMdscribe({ config: path, plugins, templateLanguage });
	};
	const settings = z.object({}).strict();
	/** A plugin that adds a block with its id, or does what `register` says. */
	const plugin = (id: string, register?: Plugin["register"]): Plugin => ({
		id,
		register:
			register ??
			((on) =>
				on("prompt.create", (_, e, next) =>
					next({
						...e,
						parts: [...e.parts, { context: `<${id}>x</${id}>`, pluginId: id, system: id }],
					}),
				)),
		settings,
	});
	const sent = () => {
		const [values, texts] = [false, true].map((stream) =>
			requests
				.find((one) => Boolean(one.stream) === stream)
				?.messages.map(({ content }) => content),
		);
		return { texts: texts ?? [], values: values ?? [] };
	};

	test("fills fields as checked values and streams ai texts, never the fixed text", async () => {
		requests.length = 0;
		valuesStatus = 200;
		const listed = await install({ documents: {} }, [
			plugin("documents", (on) =>
				on("prompt.create", (_, e, next) =>
					next({
						...e,
						parts: [
							...e.parts,
							{
								context: "<datei_kontext>Hb 9</datei_kontext>",
								pluginId: "documents",
								system: "DOC",
							},
							{ context: " ", pluginId: "audio", system: "AUDIO" },
							{ pluginId: "style", system: "STYLE" },
						],
					}),
				),
			),
		]);
		const events = await collect(listed.fill(request({ gold: { manual: "" } })));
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

		const [system, user = ""] = sent().texts;
		expect(system).toContain("DOC");
		expect(system).not.toContain("AUDIO");
		// Instructions alone are enough.
		expect(system).toContain("STYLE");
		expect(user).toContain('{% ai id="verlauf/2" %}Entlassmedikation{% /ai %}');
		expect(user).toContain('<values>\n{"gold":{"manual":""}}\n</values>');
		expect(user).toContain('<kontext id="background">\nCOPD, CRP 48\n</kontext>');
		expect(user).toContain("<datei_kontext>Hb 9</datei_kontext>");
		expect(user).toContain("14.12.2026");
		// Nothing has a value yet, so there is no letter to show.
		expect(user).not.toContain("<brief>\n");
	});

	test("both calls send the same instructions and the same message up to their task", async () => {
		requests.length = 0;
		valuesStatus = 200;
		const mdscribe = await install({ a: {} }, [plugin("a")]);
		await collect(mdscribe.fill(request({ fev1: { manual: 1.2 } })));
		const { texts, values } = sent();
		expect(values[0]).toBe(texts[0] ?? "");
		const shared = (texts[1] ?? "").slice(0, (texts[1] ?? "").indexOf("<aufgabe>"));
		expect(shared).toContain("<a>x</a>");
		expect(values[1]?.startsWith(shared)).toBe(true);
		expect(values[1]?.slice(shared.length)).toStartWith("<felder>");
	});

	test("shows the letter as it reads now, old AI texts marked, unless a plugin hides it", async () => {
		const values = {
			fev1: { manual: 1.25 },
			gruppe: { ai: "E" },
			soll: { source: 2.5 },
			"verlauf/1": { ai: "Alter KI-Text." },
			"verlauf/2": { manual: "Tiotropium von Hand" },
		};
		const plain = await install({});
		requests.length = 0;
		await collect(plain.fill(request(values)));
		const user = sent().texts[1] ?? "";
		const letter = user.slice(user.indexOf("<brief>"), user.indexOf("</brief>"));
		expect(letter).toBe(
			[
				"<brief>",
				"Musterstadt, …",
				"…",
				"",
				"## Diagnosen",
				"COPD GOLD …, Gruppe E",
				"",
				"## Lungenfunktion",
				"FEV1 1,25 (50 % Soll)",
				"",
				"## Verlauf",
				"<ki>Alter KI-Text.</ki>",
				"Medikation:",
				"Tiotropium von Hand",
				"",
				"…\n",
			].join("\n"),
		);

		requests.length = 0;
		const hide = plugin("hide", (on) =>
			on("context.patient.create", async (_, e, next) => ({
				...(await next(e)),
				letter: [],
				values: {},
			})),
		);
		const hiding = await install({ hide: {} }, [hide]);
		await collect(hiding.fill(request(values)));
		const hidden = [...sent().texts, ...sent().values].join("\n");
		expect(hidden).not.toContain("<brief>\n");
		expect(hidden).not.toContain("<values>\n");
		expect(hidden).not.toContain("Alter KI-Text");
		expect(hidden).not.toContain("1.25");
		expect(hidden).not.toContain("1,25");
	});

	test("writes numbers in the letter with a decimal comma, dates as they are", () => {
		const [part] = letterText(
			'FEV1 {% info "fev1" type="number" unit="l" /%} l, {% calc primary="p" formula="[fev1] / 2.8 * 100" round=1 /%} %, {% info "seit" /%}',
			{ fev1: { manual: 1.25 }, seit: { manual: "14.03.2026" } },
			templateLanguage,
		);
		expect(part?.text).toBe("FEV1 1,25 l, 44,6 %, 14.03.2026");
	});

	test("a section uses the result of a calculation in another one", async () => {
		requests.length = 0;
		const content = `{% section id="dx" title="Diagnosen" %}
COPD {% condition "prozent" %}{% case lt=50 %}GOLD 3{% /case %}{% case default=true %}GOLD 2{% /case %}{% /condition %}, FEV1 {% info "prozent" type="number" /%} %
{% /section %}

{% section id="lufu" title="Lungenfunktion" %}
{% calc primary="prozent" formula="[fev1] / [soll] * 100" round=0 /%} % Soll
{% /section %}`;
		const values: TagValues = { fev1: { ai: 1.25 }, soll: { manual: 2.75 } };
		const mdscribe = await install({});
		await collect(mdscribe.fill(request(values, undefined, content)));
		expect(sent().values[1]).toContain("## Diagnosen\nCOPD GOLD 3, FEV1 45 %\n");

		const variables = (all: TagValues) =>
			letterVariables(content, shownValues(all), templateLanguage);
		// A result has no origin, so pages show it as calculated, not as typed by hand.
		expect(variables(values)).toEqual({
			fev1: { origin: "ai", value: 1.25 },
			prozent: 45,
			soll: { origin: "manual", value: 2.75 },
		});
		expect(variables({ ...values, prozent: { manual: 62 } }).prozent).toEqual({
			origin: "manual",
			value: 62,
		});
	});

	test("fills a list entry by entry, checks each field, and offers a newer list to accept", async () => {
		requests.length = 0;
		valuesStatus = 200;
		const content = `{% section id="exa" title="Exazerbationen" %}
{% list "exazerbationen" label="Exazerbation" %}
- {% info "datum" type="date" /%}: {% switch "schwere" %}{% case "mittelschwer" %}mittelschwer{% /case %}{% case "schwer" %}schwer{% /case %}{% /switch %}, {% info "therapie" /%}
{% /list %}
{% /section %}`;
		const mdscribe = await install({});
		const typed: TagValues = { exazerbationen: { manual: [] } };
		const events = await collect(mdscribe.fill(request(typed, undefined, content)));
		const found = events.find(
			(event) => event.type === "values" && event.tags.includes("exazerbationen"),
		);
		expect(found).toEqual({
			emptied: ["exazerbationen"],
			origin: "ai",
			tags: ["exazerbationen"],
			type: "values",
			values: {
				exazerbationen: [{ datum: "02.03.2026", schwere: "mittelschwer", therapie: "Prednisolon" }],
			},
		});
		const fields = JSON.parse(
			/<felder>\n(.*)\n<\/felder>/u.exec(sent().values[1] ?? "")?.[1] ?? "[]",
		);
		expect(fields[0].columns.map(({ name }: { name: string }) => name)).toEqual([
			"datum",
			"schwere",
			"therapie",
		]);
		expect(fields[0].columns[1].options).toEqual(["mittelschwer", "schwer"]);

		// Emptied by hand and found again, the AI's list shows.
		const filled = run(typed, found as FillEvent).exazerbationen;
		expect(shownValues({ exazerbationen: filled ?? {} }).exazerbationen?.origin).toBe("ai");
		// A list changed by hand stays; a different AI list comes as a suggestion, the same one does not.
		const byHand = [{ datum: "02.03.2026", schwere: "schwer", therapie: "Prednisolon" }];
		const changed = run({ exazerbationen: { manual: byHand } }, found as FillEvent);
		expect(shownValues(changed).exazerbationen).toEqual({
			origin: "manual",
			suggestion: { value: filled?.ai as Value },
			value: byHand,
		});
		const same = run(
			{ exazerbationen: { manual: byHand } },
			ai({ exazerbationen: [...byHand] }, ["exazerbationen"]),
		);
		expect(shownValues(same).exazerbationen).toEqual({ origin: "manual", value: byHand });
	});

	test("runs plugins in the order of mdscribe.json and gives each its settings", async () => {
		requests.length = 0;
		const seen: unknown[] = [];
		const withSettings: Plugin<{ size: number }> = {
			id: "sized",
			register: (on) =>
				on("context.patient.create", (mdscribe, e, next) => {
					seen.push(mdscribe.settings);
					return next(e);
				}),
			settings: z.object({ size: z.number().default(3) }),
		};
		const mdscribe = await install({ b: {}, sized: {}, a: {} }, [
			plugin("a"),
			plugin("b"),
			withSettings,
			plugin("unlisted"),
		]);
		await collect(mdscribe.fill(request()));
		const user = sent().texts[1] ?? "";
		expect(user.indexOf("<b>x</b>")).toBeLessThan(user.indexOf("<a>x</a>"));
		expect(user).not.toContain("<unlisted>");
		expect(seen).toEqual([{ size: 3 }]);
	});

	test("does not ask the model when a plugin fails, and names the plugin but not the cause", async () => {
		const failing = {
			forgets: plugin("forgets", (on) =>
				on("prompt.create", (_, e, next) => {
					// oxlint-disable-next-line no-void, node/callback-return -- The plugin forgets to return what `next` gives.
					void next(e);
					return undefined as never;
				}),
			),
			throws: plugin("throws", (on) =>
				on("context.patient.create", () => {
					throw new Error("Patient Müller");
				}),
			),
			twice: plugin("twice", (on) =>
				on("context.patient.create", async (_, e, next) => {
					// oxlint-disable-next-line node/callback-return -- The plugin calls `next` twice.
					await next(e);
					return next(e);
				}),
			),
			user: plugin("user", (on) =>
				on("prompt.create", () => {
					throw new UserError("Erst die Aufnahme beenden.");
				}),
			),
		};
		const messages = [];
		for (const [id, broken] of Object.entries(failing)) {
			const mdscribe = await install({ [id]: {} }, [broken]);
			requests.length = 0;
			const events = await collect(mdscribe.fill(request()));
			expect(requests).toHaveLength(0);
			expect(events).toHaveLength(1);
			expect(events[0]).toMatchObject({
				tags: fillableTags(LETTER, templateLanguage).map(({ name }) => name),
				type: "error",
			});
			messages.push(events[0]?.type === "error" ? events[0].message : "");
		}
		expect(messages).toEqual([
			"Das Plugin „forgets“ hat bei prompt.create nichts zurückgegeben.",
			"Das Plugin „throws“ ist bei context.patient.create fehlgeschlagen (Error).",
			"Das Plugin „twice“ hat next bei context.patient.create mehr als einmal aufgerufen.",
			"Erst die Aufnahme beenden.",
		]);
	});

	test("fills only the named tags, and a failed call still lets the other arrive", async () => {
		requests.length = 0;
		const mdscribe = await install({});
		const only = await collect(mdscribe.fill(request({}, ["verlauf/1"])));
		expect(requests.filter((one) => !one.stream)).toHaveLength(0);
		expect(only.at(-1)).toMatchObject({
			tags: ["verlauf/1"],
			values: { "verlauf/1": "Rasche Besserung." },
		});
		expect(() => mdscribe.fill(request({}, ["nix"]))).toThrow("nix");

		valuesStatus = 400;
		const events = await collect(mdscribe.fill(request({}, ["fev1", "/1"])));
		valuesStatus = 200;
		expect(events).toContainEqual({ message: expect.any(String), tags: ["fev1"], type: "error" });
		expect(events).toContainEqual(expect.objectContaining({ tags: ["/1"], type: "values" }));
	});

	test("a text cut off at the length limit does not count as written", async () => {
		const mdscribe = await install({});
		ending = "length";
		const events = await collect(mdscribe.fill(request({}, ["fev1", "/1", "verlauf/1"])));
		ending = "stop";
		expect(events).toContainEqual(
			expect.objectContaining({
				tags: ["/1"],
				type: "values",
				values: { "/1": "Sehr geehrte Kollegen," },
			}),
		);
		const cut = { message: expect.stringContaining("Längengrenze"), type: "error" as const };
		expect(events).toContainEqual({ ...cut, tags: ["verlauf/1"] });
		expect(events).toContainEqual({ ...cut, tags: ["fev1"] });
		// Streamed while written, but never a finished value.
		expect(JSON.stringify(events.filter((event) => event.type === "values"))).not.toContain(
			"Rasche",
		);
	});

	test("says when the case is too long, and logs nothing of the request", async () => {
		const mdscribe = await install({});
		const logged: unknown[] = [];
		const original = console.error;
		console.error = (...args: unknown[]) => logged.push(args);
		ending = "too-long";
		const events = await collect(mdscribe.fill(request({}, ["fev1", "/1"])));
		ending = "stop";
		console.error = original;
		const tooLong = {
			message: "Der Fall ist zu lang für das Modell. Kürze den Hintergrund oder lass Dateien weg.",
			type: "error",
		};
		expect(events).toEqual(
			expect.arrayContaining([
				{ ...tooLong, tags: ["fev1"] },
				{ ...tooLong, tags: ["/1"] },
			]),
		);
		expect(events.filter((event) => event.type !== "error")).toEqual([]);
		expect(logged).toEqual([]);
	});

	test("reads a file through the plugin it is for", async () => {
		const reader = plugin("reader", (on) =>
			on("file.read", (_, e, next) =>
				e.plugin === "reader" ? { name: e.file.name, text: "gelesen" } : next(e),
			),
		);
		const mdscribe = await install({ reader: {} }, [reader]);
		const file = { data: new Uint8Array([1]), mimeType: "audio/webm", name: "a.webm" };
		expect(await mdscribe.readFile({ file, plugin: "reader" })).toEqual({
			name: "a.webm",
			text: "gelesen",
		});
		const error = await mdscribe
			.readFile({ file, plugin: "audio" })
			.catch((error_: unknown) => error_);
		expect(error).toBeInstanceOf(UserError);
		expect(String(error)).toContain("Das Plugin „audio“ nimmt keine Dateien an.");
	});
});
