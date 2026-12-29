import { describe, expect, test } from "bun:test";

import { splitSectionOutput } from "markdoc-md/parse";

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
