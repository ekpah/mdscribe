/**
 * The parts of a letter. A template with two or more top-level `{% section %}` tags
 * is drafted part by part and answered in the same section frames, as in MDScribe's
 * AI Scribe. No server dependencies, so hosts use it in the browser too.
 */

/** One part of a letter: a top-level `{% section %}` that is not an aside. */
export interface TemplateSection {
	/** The section's text in the template, such as its fields and instructions. */
	content: string;
	id: string;
	title: string;
}

const SECTION_BLOCK = /\{%\s*section\b([^%]*?)%\}([\s\S]*?)\{%\s*\/section\s*%\}/gu;
const OPEN_SECTION = /\{%\s*section\b([^%]*?)%\}([\s\S]*)$/u;
const SECTION_ID = /(?:\bid=\s*"([^"]*)"|#([\w-]+))/u;
const SECTION_TITLE = /\btitle=\s*"([^"]*)"/u;
const ASIDE_TYPE = /\btype=\s*"aside"/u;

const readSectionId = (attributes: string): string => {
	const match = SECTION_ID.exec(attributes);
	return match?.[1] ?? match?.[2] ?? "";
};

/** The parts of a letter in order, or `[]` for a template that is one text (no or one section). */
export const templateSections = (content: string): TemplateSection[] => {
	const sections = [...content.matchAll(SECTION_BLOCK)]
		.filter((match) => !ASIDE_TYPE.test(match[1] ?? ""))
		.map((match) => {
			const id = readSectionId(match[1] ?? "");
			return {
				content: (match[2] ?? "").trim(),
				id,
				title: SECTION_TITLE.exec(match[1] ?? "")?.[1]?.trim() || id,
			};
		})
		.filter((section) => section.id);
	return sections.length >= 2 ? sections : [];
};

/** A piece of a letter in reading order: a `{% section %}`, or the text between sections. */
export type LetterPart = TemplateSection | { content: string; id?: undefined };

/**
 * The whole template in reading order, cut at its `{% section %}` tags, so a page can show
 * each section with its title and actions and the text around them as it stands. Empty text
 * between sections is dropped; a template without sections is one part.
 */
export const letterParts = (content: string): LetterPart[] => {
	const parts: LetterPart[] = [];
	const addText = (text: string) => {
		if (text.trim()) {
			parts.push({ content: text.trim() });
		}
	};
	let rest = 0;
	for (const match of content.matchAll(SECTION_BLOCK)) {
		addText(content.slice(rest, match.index));
		const id = readSectionId(match[1] ?? "");
		parts.push({
			content: (match[2] ?? "").trim(),
			id,
			title: SECTION_TITLE.exec(match[1] ?? "")?.[1]?.trim() || id,
		});
		rest = match.index + match[0].length;
	}
	addText(content.slice(rest));
	return parts;
};

/**
 * Section texts of a (possibly still streaming) answer to a letter with several parts,
 * keyed by id. A trailing section without its closing tag is included as it grows.
 */
export const splitSectionOutput = (output: string): Record<string, string> => {
	const sections: Record<string, string> = {};
	let rest = 0;
	for (const match of output.matchAll(SECTION_BLOCK)) {
		const id = readSectionId(match[1] ?? "");
		if (id) {
			sections[id] = (match[2] ?? "").trim();
		}
		rest = (match.index ?? 0) + match[0].length;
	}
	const open = OPEN_SECTION.exec(output.slice(rest));
	const id = open ? readSectionId(open[1] ?? "") : "";
	if (open && id) {
		sections[id] = (open[2] ?? "").replace(/\{%[^%]*%?$/u, "").trim();
	}
	return sections;
};
