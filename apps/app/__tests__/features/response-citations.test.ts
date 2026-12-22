import { describe, expect, test } from "bun:test";

import { parse } from "@markdoc/markdoc";
import { renderToStaticMarkup } from "react-dom/server";

import { collectPassages } from "@/features/citation-engine/passages";
import { createResponseCitationSources } from "@/features/response-citations/server";
import { parseCitationSource } from "@/lib/citations/source";
import { formatTranscriptText } from "@/plugins/audio/transcript-format";
import { locateTranscriptQuote } from "@/plugins/audio/transcript-quote";

import renderMarkdocAsReact from "../../../../packages/markdoc-md/render/utils/render-markdoc-as-react";
import { addScribeCitations } from "../../features/response-citations/markup";

const source = 'mdscribe://input/a`b"c\\d';
const quote = 'CRP `112` "mg/l".\\\nNa 140.';
const tag = (body: string) =>
	`{% cite citations=[{source: ${JSON.stringify(source)}, quote: ${JSON.stringify(quote)}}] %}${body}{% /cite %}`;

describe("AIScribe presentation code normalization", () => {
	test.each([
		["Before `CRP 112` after.", "Before CRP 112 after."],
		// Fenced lines continue the surrounding paragraph; a blank line would show as an empty line.
		["Before.\n```text\nCRP 112\n```\nAfter.", "Before.\nCRP 112\nAfter."],
		["~~~text\nCRP 112\n~~~", "CRP 112\n"],
		["```text\nCRP 112", "CRP 112"],
		["~~~text\nCRP 112\n~~", "CRP 112\n"],
		["`", ""],
		["``", ""],
		["```med", ""],
		["`CRP 112", "CRP 112"],
		["    CRP 112\n    Na 140", "CRP 112\nNa 140"],
		["\tCRP 112\n\tNa 140", "CRP 112\nNa 140"],
		["```CRP 112```", "CRP 112"],
		["``a`b``", "a\\`b"],
		[
			"# Befund\n**CRP** 112 mg/l.\n\n- Alpha\n    - Beta\n\n> Na 140",
			"# Befund\n**CRP** 112 mg/l.\n\n&nbsp;\n\n- Alpha\n    - Beta\n\n&nbsp;\n\n> Na 140",
		],
		// Blank lines stay visible; a list continuation keeps its indentation.
		["A\n\n\n- B\n\n  C", "A\n\n&nbsp;\n\n\n- B\n\n  &nbsp;\n\n  C"],
		["Text with \\`literal\\` ticks and 3.5 mg/l.", "Text with \\`literal\\` ticks and 3.5 mg/l."],
	])("normalizes without citations: %j", (draft, expected) => {
		expect(addScribeCitations(draft, [])).toBe(expected);
	});

	test("original asymmetric offsets survive before, inside and after code on the same line", () => {
		const draft = "A. `CRP 112; Na 140.` Afterwards normal.";
		const facts = ["A.", "CRP 112", "Na 140.", "Afterwards normal."];
		const citations = facts.map((fact) => ({
			citations: [{ quote, source }],
			end: draft.indexOf(fact) + fact.length,
			start: draft.indexOf(fact),
		}));
		expect(addScribeCitations(draft, citations)).toBe(
			`${tag("A.")} ${tag("CRP 112")}; ${tag("Na 140.")} ${tag("Afterwards normal.")}`,
		);
	});

	test("ranges may include delimiters, indentation and fences; attributes stay opaque", () => {
		for (const draft of ["`CRP 112`", "```text\nCRP 112\n```", "    CRP 112"]) {
			const result = addScribeCitations(draft, [
				{ citations: [{ quote, source }], end: draft.length, start: 0 },
			]);
			expect(result).toBe(tag(addScribeCitations(draft, [])));
			const cite = [...parse(result).walk()].find((node) => node.tag === "cite");
			expect(cite?.attributes.citations).toEqual([{ quote, source }]);
		}
	});

	test.each([
		"`CRP 112; Na 140.`",
		"```text\nCRP 112; Na 140.\n```",
		"~~~text\nCRP 112; Na 140.\n~~",
		"    CRP 112; Na 140.",
		"        CRP 112; Na 140.",
		"`CRP 112; Na 140.",
	])("actual renderer keeps both marks and no raw tags: %j", (draft) => {
		const result = addScribeCitations(
			draft,
			["CRP 112", "Na 140."].map((fact) => ({
				citations: [{ quote, source }],
				end: draft.indexOf(fact) + fact.length,
				start: draft.indexOf(fact),
			})),
		);
		const html = renderToStaticMarkup(renderMarkdocAsReact(result, { layout: "template" }));
		expect(html.match(/<mark\b/gu)).toHaveLength(2);
		expect(html).toContain(">CRP 112</mark>");
		expect(html).toContain(">Na 140.</mark>");
		expect(html).not.toMatch(/<pre\b|<code\b|\{%/u);
	});

	test("every streamed prefix preserves available clinical content and original fact offsets", () => {
		const draft = "```text\nCRP 112 mg/l.\n```\nAfter.";
		const start = draft.indexOf("CRP");
		const end = start + "CRP 112 mg/l.".length;
		for (let length = 0; length <= draft.length; length += 1) {
			const prefix = draft.slice(0, length);
			const result = addScribeCitations(
				prefix,
				length >= end ? [{ citations: [{ quote, source }], end, start }] : [],
			);
			expect(result.includes("```text")).toBe(false);
			if (length >= end) {
				expect(result).toContain(tag("CRP 112 mg/l."));
			}
		}
	});
});

describe("audio transcript citations", () => {
	test("a cited transcript line points to its recording and to the time it was said", () => {
		const transcription = {
			backend: "stt" as const,
			text: "Rauchen Sie? Ich rauche seit 20 Jahren.",
			words: [
				{ end: 0.5, speaker: "0", start: 0, text: "Rauchen" },
				{ end: 1, speaker: "0", start: 0.6, text: "Sie?" },
				{ end: 3.2, speaker: "1", start: 3, text: "Ich" },
				{ end: 3.6, speaker: "1", start: 3.3, text: "rauche" },
				{ end: 3.9, speaker: "1", start: 3.7, text: "seit" },
				{ end: 4.2, speaker: "1", start: 4, text: "20" },
				{ end: 4.8, speaker: "1", start: 4.3, text: "Jahren." },
			],
		};
		const sources = createResponseCitationSources({
			contextFiles: [],
			inputs: [],
			ocrResults: [],
			transcripts: [
				{
					id: "audio-1",
					kind: "transcript",
					name: "Aufnahme 1",
					text: formatTranscriptText(transcription),
				},
				// Without a recording ID nothing could play it: not a source.
				{ kind: "transcript", name: "Aufnahme 2", text: "Diktat" },
			],
		});
		expect(sources.map((entry) => ({ label: entry.label, source: entry.source }))).toEqual([
			{ label: "Aufnahme 1", source: "mdscribe://input/audio-1" },
		]);
		// The citation engine stores the literal line, speaker label included.
		const passage = collectPassages(sources).find(({ text }) => text.includes("rauche"));
		expect(passage?.quote).toBe("Sprecher 2: Ich rauche seit 20 Jahren.");
		expect(parseCitationSource(passage?.source)).toMatchObject({ id: "audio-1", kind: "input" });
		expect(locateTranscriptQuote(transcription, passage?.quote ?? "")).toMatchObject({
			end: 4.8,
			start: 3,
		});
	});
});
