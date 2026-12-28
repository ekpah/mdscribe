/**
 * The parts of a letter: its top-level `{% section %}` tags and the fixed text around them.
 * No server dependencies, so hosts use it in the browser too.
 */

/** One top-level `{% section %}` of a letter. */
interface TemplateSection {
	/** The section's text in the template, such as its fields and instructions. */
	/** A working view beside the letter (`type="aside"`): filled, but never copied or written by the model. */
	aside?: true;
	content: string;
	id: string;
	title: string;
}

const SECTION_BLOCK = /\{%\s*section\b([^%]*?)%\}([\s\S]*?)\{%\s*\/section\s*%\}/gu;
const SECTION_ID = /(?:\bid=\s*"([^"]*)"|#([\w-]+))/u;
const SECTION_TITLE = /\btitle=\s*"([^"]*)"/u;
const SECTION_ASIDE = /\btype=\s*"aside"/u;

const readSectionId = (attributes: string): string => {
	const match = SECTION_ID.exec(attributes);
	return match?.[1] ?? match?.[2] ?? "";
};

/** A piece of a letter in reading order: a `{% section %}`, or the text between sections. */
export type LetterPart = TemplateSection | { aside?: undefined; content: string; id?: undefined };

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
			...(SECTION_ASIDE.test(match[1] ?? "") ? { aside: true as const } : {}),
			content: (match[2] ?? "").trim(),
			id,
			title: SECTION_TITLE.exec(match[1] ?? "")?.[1]?.trim() || id,
		});
		rest = match.index + match[0].length;
	}
	addText(content.slice(rest));
	return parts;
};
