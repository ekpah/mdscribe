import { describe, expect, test } from "bun:test";

import { splitSectionOutput } from "markdoc-md/parse";

import { letterTexts } from "@/features/template-tags/letter";
import { composeTemplatePrompt, evidenceInputs } from "@/orpc/scribe/prompts/template";

const LETTER = `{% section id="diagnosen" title="Diagnosen" %}
{% ai %}Hauptdiagnose{% /ai %}
{% /section %}

{% section id="epikrise" title="Epikrise" %}
Verlauf: {% info "Verlauf" /%}
{% /section %}`;

const template = { content: LETTER, examples: [], information: "", title: "Entlassbrief" };

describe("template prompt", () => {
	test("a sectioned template asks for section tags and allows only them as Markdoc output", () => {
		const [system, user] = composeTemplatePrompt({ notes: "Notizen", template });
		expect(system?.content).toContain(
			'{% section id="…" %}fertiger Text des Abschnitts{% /section %}',
		);
		expect(system?.content).toContain("außer den {% section %}-Rahmen niemals Markdoc-Syntax");
		expect(system?.content).not.toContain("niemals Markdoc-Syntax aus (kein {% ... %})");
		// The template reaches the model unchanged.
		expect(user?.content).toContain(LETTER);
	});

	test("section regeneration sends every section, including the target's draft, and names the target", () => {
		const input = {
			background: " Labor: CRP 112 ",
			notes: "Rö-Thorax: Infiltrat re.",
			sections: { diagnosen: "Pneumonie (bearbeitet)", epikrise: "alter Text" },
			targetSectionId: "epikrise",
			template,
			todaysDate: "18.10.2026",
		};
		const [, user] = composeTemplatePrompt(input);
		// Citations point only to evidence, by the id in the prompt: never to typed notes
		// or to the letter's own sections, which a regeneration overwrites.
		expect(evidenceInputs(input)).toEqual([
			{ id: "background", name: "Hintergrundinformationen", text: "Labor: CRP 112" },
		]);
		const document = user?.content.match(/<dokument>([\s\S]*)<\/dokument>/)?.[1] ?? "";
		// The context uses the same syntax as the answer, so it splits the same way.
		expect(splitSectionOutput(document)).toEqual({
			diagnosen: "Pneumonie (bearbeitet)",
			epikrise: "alter Text",
		});
		expect(user?.content).toContain('id="epikrise") neu');
	});

	test("Hintergrundinformationen reach the model as <kontext> with the do-not-copy rule", () => {
		const [system, user] = composeTemplatePrompt({
			background: "  Labor 02.10.: Na 139, K 4,6  ",
			notes: "Notizen",
			template,
		});
		expect(system?.content).toContain(
			"<kontext> enthält Hintergrundinformationen von vor der aktuellen Vorstellung",
		);
		expect(user?.content).toContain(
			'<kontext id="background">\nLabor 02.10.: Na 139, K 4,6\n</kontext>',
		);
		expect(user?.content).toContain('<notizen id="notes">\nNotizen\n</notizen>');

		const [, withoutBackground] = composeTemplatePrompt({
			background: " ",
			notes: "Notizen",
			template,
		});
		expect(withoutBackground?.content).not.toContain("<kontext>");
	});

	test("templates without sections ask for plain text without Markdoc", () => {
		const [system] = composeTemplatePrompt({
			notes: "Notizen",
			template: { content: "{% ai %}Text{% /ai %}", examples: [], information: "", title: "Kurz" },
		});
		expect(system?.content).not.toContain("{% section");
		expect(system?.content).toContain("niemals Markdoc-Syntax aus (kein {% ... %})");
	});

	test("regenerating a template without sections sends its current text as the draft", () => {
		const shortTemplate = {
			content: "{% ai %}Text{% /ai %}",
			examples: [],
			information: "",
			title: "Kurz",
		};
		const [, user] = composeTemplatePrompt({
			notes: "Notizen",
			sections: { text: "bisheriger Entwurf" },
			targetSectionId: "text",
			template: shortTemplate,
		});
		expect(user?.content).toContain("<entwurf>\nbisheriger Entwurf\n</entwurf>");
		expect(user?.content).not.toContain("<dokument>");
		// A first generation has no draft to rewrite.
		const [, first] = composeTemplatePrompt({
			notes: "Notizen",
			sections: { text: "" },
			targetSectionId: "text",
			template: shortTemplate,
		});
		expect(first?.content).not.toContain("<entwurf>");
	});
});

describe("aside sections in the prompt", () => {
	const ASIDE = `{% section id="lufu" title="Lungenfunktion" type="aside" %}
Arbeitsansicht FEV1 {% info "FEV1" /%}
{% /section %}`;
	const withAside = `${LETTER.replace('\n\n{% section id="epikrise"', `\n\n${ASIDE}\n\n{% section id="epikrise"`)}`;

	test("the model never sees an aside, its content or its id", () => {
		const [system, user] = composeTemplatePrompt({
			notes: "Notizen",
			template: { ...template, content: withAside },
		});
		expect(system?.content).toContain("{% section %}-Abschnitten");
		expect(user?.content).toContain(LETTER);
		expect(user?.content).not.toContain("lufu");
		expect(user?.content).not.toContain("Arbeitsansicht FEV1");
	});

	test("an aside is not a regeneration target and not part of <dokument>", () => {
		const [, user] = composeTemplatePrompt({
			sections: { diagnosen: "Pneumonie", lufu: "Werte" },
			targetSectionId: "lufu",
			template: { ...template, content: withAside },
		});
		expect(user?.content).not.toContain("<aufgabe>");
		expect(user?.content).not.toContain("lufu");
	});
});

describe("texts outside the sections", () => {
	const letter = `Sehr geehrte Kollegen,

wir berichten über {% info "Name" /%}, {% ai %}Alter und Aufnahmegrund{% /ai %}.

{% section id="lufu" title="Lungenfunktion" type="aside" %}
{% ai %}nur für die Arbeitsansicht{% /ai %}
{% /section %}

${LETTER}

{% ai %}
Bitte an die Weiterbehandler
{% /ai %}

Mit freundlichen Grüßen`;
	const outside = { ...template, content: letter };

	test("each AI text outside is asked for in a frame of its own, at its place in the fixed text", () => {
		const [system, user] = composeTemplatePrompt({ notes: "Notizen", template: outside });
		expect(user?.content).toContain(
			'über {% info "Name" /%}, {% section id="/1" title="Freitext 1" %}{% ai %}Alter und Aufnahmegrund{% /ai %}{% /section %}.',
		);
		expect(user?.content).toContain(LETTER);
		// The frames and the editor's fields must carry the same ids, whose order is reading order.
		const content = user?.content.match(/<content>([\s\S]*)<\/content>/)?.[1] ?? "";
		expect(Object.keys(splitSectionOutput(content))).toEqual(["/1", "diagnosen", "epikrise", "/2"]);
		expect(letterTexts(letter).map(({ id }) => id)).toEqual(["/1", "diagnosen", "epikrise", "/2"]);
		expect(system?.content).toContain("<freitexte>");
	});

	test("one can be rewritten alone, with its draft and the sections as context", () => {
		const [, user] = composeTemplatePrompt({
			sections: { "/2": "Bitte Kontrolle.", diagnosen: "Pneumonie" },
			targetSectionId: "/2",
			template: outside,
		});
		expect(user?.content).toContain('„Freitext 2“ (id="/2") neu');
		const document = user?.content.match(/<dokument>([\s\S]*)<\/dokument>/)?.[1] ?? "";
		expect(splitSectionOutput(document)).toEqual({
			"/2": "Bitte Kontrolle.",
			diagnosen: "Pneumonie",
		});
	});

	test("fixed text without AI texts changes neither the template nor the instructions", () => {
		const content = `Sehr geehrte Kollegen,\n\n${LETTER}\n\nMit freundlichen Grüßen`;
		const [system, user] = composeTemplatePrompt({ template: { ...template, content } });
		expect(user?.content).toContain(content);
		expect(system?.content).not.toContain("<freitexte>");
	});
});
