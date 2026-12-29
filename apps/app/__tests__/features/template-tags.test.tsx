import { describe, expect, test } from "bun:test";

import { renderTipTapHTML } from "markdoc-md-editor/conversion";
import { createTagCatalog, defineTag, variable } from "markdoc-md/config";
import {
	analyzeMarkdocTemplate,
	getTemplateAsides,
	getTemplateSections,
	isAsideSection,
	removeAsideSections,
	splitSectionOutput,
	validateMarkdocTemplate,
} from "markdoc-md/parse";
import { renderMarkdocAsReact } from "markdoc-md/react";
import { renderToStaticMarkup } from "react-dom/server";

import { templateTagComponents } from "../../features/template-tags/components";
import {
	appMarkdocConfig,
	templateTagCatalog,
	validateAppTemplate,
} from "../../features/template-tags/config";

const LETTER = `{% section id="diagnosen" title="Diagnosen" %}
{% ai %}Hauptdiagnose{% /ai %}
{% /section %}

{% section id="anamnese" %}
Nikotin: {% switch "Raucher" type="boolean" %}{% case "true" %}{% info "Packungsjahre" type="number" unit="py" /%} py{% /case %}{% case "false" %}Nichtraucher{% /case %}{% /switch %}

- Punkt
{% /section %}`;

const INLINE = 'Verlauf: {% ai %}kurz (extern) zusammenfassen{% /ai %} {% info "Datum" /%}';
const BLOCK = "{% ai %}\nAbsatz mit Aufnahmegrund.\n{% /ai %}\n\nText";

const ids = (content: string) =>
	validateAppTemplate(content).flatMap((d) => (d.code === "markdoc-schema" ? [d.id] : [d.code]));

const renderTemplate = (source: string) =>
	renderToStaticMarkup(
		renderMarkdocAsReact(source, {
			components: templateTagComponents,
			config: appMarkdocConfig,
			layout: "template",
		}),
	);

describe("app template tags", () => {
	test("markdoc-md alone does not know them; the app config accepts them", () => {
		expect(validateMarkdocTemplate(INLINE).map((d) => d.code)).toContain("markdoc-schema");
		expect(validateAppTemplate(INLINE)).toEqual([]);
		expect(validateAppTemplate(BLOCK)).toEqual([]);
		expect(validateAppTemplate(LETTER)).toEqual([]);
	});

	test("variables inside sections and instructions are found like any other", () => {
		const names = analyzeMarkdocTemplate(LETTER, appMarkdocConfig).variables.map((v) => v.name);
		expect(names).toEqual(["Raucher", "Packungsjahre"]);
	});

	test("a section needs a well-formed id, sits at the top level and owns all content", () => {
		expect(ids("{% section %}\nText\n{% /section %}")).toContain("attribute-missing-required");
		expect(ids('{% section id="a b" %}\nText\n{% /section %}')).toEqual(["section-id-invalid"]);
		expect(ids('Text {% section id="a" %}B{% /section %}')).toContain("tag-placement-invalid");
		expect(
			ids('{% section id="a" %}\n{% section id="b" %}\nText\n{% /section %}\n{% /section %}'),
		).toEqual(["section-nested"]);
		expect(
			ids('{% section id="a" %}\nA\n{% /section %}\n\n{% section id="a" %}\nB\n{% /section %}'),
		).toEqual(["section-duplicate-id"]);
		expect(ids('Vorab\n\n{% section id="a" %}\nA\n{% /section %}')).toEqual([
			"section-content-outside",
		]);
		// Empty lines, such as the editor's trailing &nbsp; paragraph, are not content.
		expect(ids('{% section id="a" %}\nA\n{% /section %}\n\n&nbsp;\n\n&nbsp;\n\n')).toEqual([]);
	});

	test("instructions render muted and marked for copying, inline and as a block", () => {
		expect(renderTemplate(INLINE)).toContain(
			'<span data-markdoc-ai="" style="color:#888;font-style:italic">kurz (extern) zusammenfassen</span>',
		);
		expect(renderTemplate(BLOCK)).toMatch(
			/<div data-markdoc-ai="" style="[^"]*"><div data-template-line="" style="margin:0">Absatz mit Aufnahmegrund\.<\/div><\/div>/u,
		);
	});

	test("a section renders its title as a bold first line, falling back to the id", () => {
		const html = renderTemplate(LETTER);
		// Copied rich text keeps inline styles, not classes: the title stays a bold line.
		expect(html).toContain('data-section-id="diagnosen"');
		expect(html).toContain('data-template-line="" style="font-weight:600">Diagnosen</div>');
		expect(html).toContain('style="font-weight:600">anamnese</div>');
	});

	test("the editor receives an element per tag", () => {
		const html = renderTipTapHTML(`${INLINE}\n\n${LETTER}`, { config: appMarkdocConfig });
		expect(html).toContain("<Ai>kurz (extern) zusammenfassen</Ai>");
		expect(html).toContain('<Section id="diagnosen" title="Diagnosen">');
	});
});

describe("getTemplateSections", () => {
	test("returns each section's id and title, reads #id, and nothing for fewer than two sections", () => {
		expect(getTemplateSections(LETTER)).toEqual([
			{ id: "diagnosen", title: "Diagnosen" },
			{ id: "anamnese", title: "anamnese" },
		]);
		// A sole section is no section: a document has two or more of them or none.
		expect(getTemplateSections("{% section #befunde %}\nB\n{% /section %}")).toEqual([]);
		expect(getTemplateSections("Kein Abschnitt")).toEqual([]);
	});
});

describe("splitSectionOutput", () => {
	test("reads a streaming response, including the unfinished last section", () => {
		const partial =
			'Vorab ignoriert\n{% section id="diagnosen" %}\nPneumonie rechts\n{% /section %}\n\n{% section id="epikrise" %}\nDie Aufnahme erf';
		expect(splitSectionOutput(partial)).toEqual({
			diagnosen: "Pneumonie rechts",
			epikrise: "Die Aufnahme erf",
		});
		expect(splitSectionOutput('{% section id="a" %}Text{% /sec')).toEqual({ a: "Text" });
		expect(splitSectionOutput('<section id="a">Text</section>')).toEqual({});
	});
});

const WITH_ASIDE = `{% section id="anamnese" title="Anamnese" %}
Text A
{% /section %}

{% section id="lufu" title="Lungenfunktion" type="aside" %}
FEV1: {% info "FEV1" type="number" unit="l" /%}
{% /section %}

{% section id="beurteilung" title="Beurteilung" %}
Text B
{% /section %}`;

describe("aside sections", () => {
	test("a template without type behaves exactly as before", () => {
		expect(validateAppTemplate(LETTER)).toEqual([]);
		expect(getTemplateSections(LETTER).map((section) => section.id)).toEqual([
			"diagnosen",
			"anamnese",
		]);
		expect(getTemplateAsides(LETTER)).toEqual([]);
		expect(removeAsideSections(LETTER)).toBe(LETTER);
		expect(renderTemplate(LETTER)).not.toContain("data-markdoc-aside");
	});

	test("only text sections are letter parts; each aside sits above the next part", () => {
		expect(validateAppTemplate(WITH_ASIDE)).toEqual([]);
		expect(getTemplateSections(WITH_ASIDE).map((section) => section.id)).toEqual([
			"anamnese",
			"beurteilung",
		]);
		expect(getTemplateAsides(WITH_ASIDE)).toEqual([
			{ before: "beurteilung", id: "lufu", title: "Lungenfunktion" },
		]);
		// One text section with an aside is no multi-part letter.
		const single = WITH_ASIDE.slice(0, WITH_ASIDE.lastIndexOf("\n\n{% section"));
		expect(getTemplateSections(single)).toEqual([]);
		expect(getTemplateAsides(single)).toEqual([]);
	});

	test("model output for an aside id is ignored; the template split can include asides", () => {
		const output =
			'{% section id="anamnese" %}A{% /section %}\n{% section id="lufu" type="aside" %}erfunden{% /section %}\n{% section id="beurteilung" %}B';
		expect(splitSectionOutput(output)).toEqual({ anamnese: "A", beurteilung: "B" });
		expect(splitSectionOutput(WITH_ASIDE, { asides: true }).lufu).toBe(
			'FEV1: {% info "FEV1" type="number" unit="l" /%}',
		);
	});

	test("removeAsideSections leaves the letter parts without a gap", () => {
		expect(removeAsideSections(WITH_ASIDE)).toBe(
			'{% section id="anamnese" title="Anamnese" %}\nText A\n{% /section %}\n\n{% section id="beurteilung" title="Beurteilung" %}\nText B\n{% /section %}',
		);
	});

	test("section rules apply to asides: unique ids, top level, a known type", () => {
		const duplicate = WITH_ASIDE.replace('id="lufu"', 'id="anamnese"');
		expect(ids(duplicate)).toEqual(["section-duplicate-id"]);
		expect(ids(WITH_ASIDE.replace('type="aside"', 'type="grafik"'))).toEqual([
			"attribute-value-invalid",
		]);
		expect(
			ids(
				'{% section id="a" %}\n{% section id="b" type="aside" %}\nX\n{% /section %}\n{% /section %}',
			),
		).toEqual(["section-nested"]);
	});

	test("an aside renders as a marked working view; editor HTML keeps its type", () => {
		const html = renderTemplate(WITH_ASIDE);
		expect(html).toMatch(/<section[^>]*data-markdoc-aside=""[^>]*data-section-id="lufu"/u);
		expect(html).toContain("Arbeitsansicht");
		expect(renderTipTapHTML(WITH_ASIDE, { config: appMarkdocConfig })).toContain(
			'<Section id="lufu" title="Lungenfunktion" type="aside">',
		);
	});

	test("an aside-only display tag is valid in an aside, not in a text section or outside sections", () => {
		const gauge = defineTag({
			attributes: { value: variable({ domain: "number" }) },
			description: "Test display tag",
			asideOnly: true,
			name: "gauge",
			render: "Gauge",
			selfClosing: true,
		});
		// The app's own config plus the display tag, checked through Markdoc validation.
		const config = {
			...appMarkdocConfig,
			tags: {
				...appMarkdocConfig.tags,
				...createTagCatalog([gauge], { aside: isAsideSection }).tags,
			},
		};
		const placement = (content: string) =>
			validateMarkdocTemplate(content, config).map((d) =>
				d.code === "markdoc-schema" ? d.id : d.code,
			);
		const tag = '{% gauge value="FEV1" /%}';
		expect(placement(WITH_ASIDE.replace("FEV1: ", `${tag}\n`))).toEqual([]);
		expect(placement(WITH_ASIDE.replace("Text A", tag))).toEqual(["tag-aside-only"]);
		// Outside the sections it also breaks the section rule, now part of markdoc-md.
		expect(placement(`${tag}\n\n${WITH_ASIDE}`)).toEqual([
			"tag-aside-only",
			"section-content-outside",
		]);
	});

	test("the app's tags come from their definitions; section comes from markdoc-md", () => {
		expect(templateTagCatalog.definitions.map((definition) => definition.name)).toEqual(["ai"]);
		expect(appMarkdocConfig.tags?.section?.attributes?.type).toBeDefined();
		expect(templateTagCatalog.guidance).toHaveLength(1);
	});
});
