import { parseTags } from "@markdoc/markdoc";

/**
 * The parts of a letter: its top-level `{% section %}` tags and the fixed text around them.
 * No server dependencies, so hosts use it in the browser too.
 */

/** One top-level `{% section %}` of a letter. */
interface TemplateSection {
	/** A working view beside the letter (`type="aside"`): filled, but never copied or written by the model. */
	aside?: true;
	/** The section's text in the template, such as its fields and instructions. */
	content: string;
	id: string;
	title: string;
}

/** An opening or closing tag as Markdoc reads it; `end` is the position after it. */
interface TagToken {
	attributes: Record<string, unknown>;
	end: number;
	isOpening: boolean;
	start: number;
}

/** The opening and closing `name` tags of a text, also of one still being written. */
export const tagTokens = (text: string, name: string): TagToken[] =>
	parseTags(text).flatMap(({ end = 0, meta, start = 0, type }) =>
		meta?.tag === name && (type === "tag_open" || type === "tag_close")
			? [
					{
						attributes: Object.fromEntries(
							(meta.attributes ?? []).map((entry: { name: string; value: unknown }) => [
								entry.name,
								entry.value,
							]),
						),
						end: end + 1,
						isOpening: type === "tag_open",
						start,
					},
				]
			: [],
	);

/** Every `name` tag with content, such as `{% ai %}…{% /ai %}`, in reading order. They do not nest. */
export const tagBlocks = (template: string, name: string) => {
	const blocks: {
		attributes: TagToken["attributes"];
		content: string;
		end: number;
		start: number;
	}[] = [];
	let open: TagToken | undefined;
	for (const token of tagTokens(template, name)) {
		if (token.isOpening) {
			open ??= token;
		} else if (open) {
			const { attributes, end, start } = open;
			blocks.push({
				attributes,
				content: template.slice(end, token.start),
				end: token.end,
				start,
			});
			open = undefined;
		}
	}
	return blocks;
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
	for (const { attributes, content: text, end, start } of tagBlocks(content, "section")) {
		addText(content.slice(rest, start));
		const id = String(attributes.id ?? "");
		parts.push({
			...(attributes.type === "aside" ? { aside: true as const } : {}),
			content: text.trim(),
			id,
			title: String(attributes.title ?? "").trim() || id,
		});
		rest = end;
	}
	addText(content.slice(rest));
	return parts;
};
