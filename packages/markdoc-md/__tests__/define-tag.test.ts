import { describe, expect, test } from "bun:test";

import type { Node } from "@markdoc/markdoc";

import { createTagCatalog, defineTag, markdocMd, variable } from "../config";
import { markdocConfig } from "../markdoc-config";
import { validateMarkdocTemplate } from "../parse/validate-markdoc-template";

// Test-only display tag: it shows a value and belongs in an aside.
const gauge = defineTag({
	asideOnly: true,
	attributes: { value: variable({ type: "number" }) },
	description: "Shows a number against its range.",
	name: "gauge",
	prompt: "{% gauge /%}: Anzeige, nie ausgeben.",
	render: "Gauge",
	selfClosing: true,
});
const band = defineTag({
	description: "One band of a scale.",
	name: "band",
	render: "Band",
	selfClosing: true,
});
const scale = defineTag({
	children: ["band"],
	description: "A scale of bands.",
	name: "scale",
	render: "Scale",
});
// The host's aside container, here a plain tag.
const panel = defineTag({ description: "Aside container.", name: "panel", render: "Panel" });

const catalog = createTagCatalog([gauge, band, scale, panel], {
	aside: (node: Node) => node.type === "tag" && node.tag === "panel",
});
const config = { ...markdocConfig, tags: { ...markdocConfig.tags, ...catalog.tags } };
const ids = (content: string) =>
	validateMarkdocTemplate(content, config).map((d) =>
		d.code === "markdoc-schema" ? d.id : d.code,
	);

describe("defineTag catalog", () => {
	test("derives Markdoc schemas and the model guidance lines", () => {
		expect(catalog.tags.gauge).toMatchObject({ render: "Gauge", selfClosing: true });
		expect(catalog.tags.gauge?.description).toBe("Shows a number against its range.");
		expect(catalog.guidance).toEqual(["{% gauge /%}: Anzeige, nie ausgeben."]);
		expect(ids('{% panel %}\n{% gauge value=" " /%}\n{% /panel %}')).toEqual([
			"variable-name-empty",
		]);
	});

	test("an asideOnly tag is valid only inside an aside container, through Markdoc validation", () => {
		expect(ids('{% panel %}\n{% gauge value="FEV1" /%}\n{% /panel %}')).toEqual([]);
		expect(ids('{% panel %}\n- {% gauge value="FEV1" /%}\n{% /panel %}')).toEqual([]);
		expect(ids('{% gauge value="FEV1" /%}')).toEqual(["tag-aside-only"]);
		expect(ids('{% scale %}\n{% gauge value="FEV1" /%}\n{% /scale %}')).toContain("tag-aside-only");
		const [diagnostic] = validateMarkdocTemplate('Text\n\n{% gauge value="FEV1" /%}', config);
		expect(diagnostic).toMatchObject({
			code: "markdoc-schema",
			location: { start: { line: 2 } },
			severity: "error",
		});
	});

	test("children make child-only tags and limit what the parent accepts", () => {
		expect(ids("{% scale %}\n{% band /%}\n{% /scale %}")).toEqual([]);
		expect(ids("{% scale %}\n- {% band /%}\n{% /scale %}")).toEqual([]);
		expect(ids("{% band /%}")).toEqual(["tag-parent-invalid"]);
		expect(ids("{% panel %}\n{% band /%}\n{% /panel %}")).toEqual(["tag-parent-invalid"]);
		// Tags outside the catalog are limited too.
		expect(ids('{% scale %}\n{% info "x" /%}\n{% /scale %}')).toEqual(["tag-child-invalid"]);
		// Only direct children count: a band in a panel in a scale is misplaced twice.
		expect(ids("{% scale %}\n{% panel %}\n{% band /%}\n{% /panel %}\n{% /scale %}")).toEqual([
			"tag-child-invalid",
			"tag-parent-invalid",
		]);
	});

	test("without an aside option nothing counts as an aside", () => {
		const bare = createTagCatalog([gauge]);
		const bareConfig = { ...markdocConfig, tags: { ...markdocConfig.tags, ...bare.tags } };
		expect(
			validateMarkdocTemplate('{% gauge value="x" /%}', bareConfig).map((d) => d.code),
		).toEqual(["markdoc-schema"]);
	});

	test("keeps a definition's own validate rules", () => {
		const strict = createTagCatalog([
			defineTag({
				description: "Needs text.",
				name: "strict",
				render: "Strict",
				validate: (node) =>
					node.children.length ? [] : [{ id: "strict-empty", level: "error", message: "Empty" }],
			}),
		]);
		const strictConfig = { ...markdocConfig, tags: { ...markdocConfig.tags, ...strict.tags } };
		expect(
			validateMarkdocTemplate("{% strict %}{% /strict %}", strictConfig).map((d) =>
				d.code === "markdoc-schema" ? d.id : d.code,
			),
		).toEqual(["strict-empty"]);
	});

	test("reports read-only variable references and rejects duplicate names", () => {
		expect(
			catalog
				.variableReferences('{% panel %}\n{% gauge value="FEV1" /%}\n{% /panel %}')
				.map(({ attribute, type, name, tag }) => ({ attribute, type, name, tag })),
		).toEqual([{ attribute: "value", type: "number", name: "FEV1", tag: "gauge" }]);
		expect(() => createTagCatalog([gauge, gauge])).toThrow("defined more than once");
	});
});

describe("markdocMd", () => {
	test("knows the host's tags beside the built-in ones and words every problem in German", () => {
		const language = markdocMd({
			tags: [
				defineTag({
					description: "A stamp.",
					message: (diagnostic) =>
						diagnostic.code === "markdoc-schema" && diagnostic.id === "stamp-empty"
							? "Der Stempel ist leer."
							: undefined,
					name: "stamp",
					render: "Stamp",
					validate: (node) =>
						node.children.length === 0
							? [{ id: "stamp-empty", level: "error", message: "The stamp is empty." }]
							: [],
				}),
			],
		});
		const messages = (content: string) => language.validate(content).map(language.message);
		expect(messages('Vorab {% info "a" /%}\n\n{% stamp %}ok{% /stamp %}')).toEqual([]);
		// One from the host's tag, one from a built-in tag, and the ones no tag owns.
		expect(messages("{% stamp /%}")).toEqual(["Der Stempel ist leer."]);
		expect(messages('{% calc "x" formula="[x] + 1" /%}')).toEqual([
			"Calc „x“ hängt von sich selbst ab.",
		]);
		expect(messages("{% liste %}a{% /liste %}")).toEqual(["Unbekannter Tag „liste“."]);
		expect(messages('{% info "a" type="number" /%} {% info "a" type="date" /%}')).toEqual([
			"„a“ wird sowohl als Zahl als auch als Datum verwendet.",
		]);
	});
});
