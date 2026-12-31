import { letterPieces } from "@mdscribe/core/case";
import { tagBlocks } from "@mdscribe/core/sections";

/** A text of a letter that the model writes: a section, or an `{% ai %}` outside the sections. */
export interface LetterText {
	id: string;
	/** An `{% ai %}` outside the sections: its text stands in the fixed text, without a heading. */
	outside: boolean;
	/** The section's text in the template, or the instruction. */
	template: string;
	title: string;
}

/**
 * The texts the model writes for a letter, in reading order. An `{% ai %}` outside the
 * sections has its position as id (`/1`, `/2` …), which no section can have.
 */
export const letterTexts = (content: string): LetterText[] =>
	letterPieces(content).flatMap((piece): LetterText[] => {
		if (piece.aside) {
			return [];
		}
		if (piece.id) {
			return [{ id: piece.id, outside: false, template: piece.content, title: piece.title }];
		}
		return piece.segments.flatMap((segment) =>
			"name" in segment
				? [
						{
							id: segment.name,
							outside: true,
							template: segment.instruction,
							title: `Freitext ${segment.name.slice(1)}`,
						},
					]
				: [],
		);
	});

/**
 * The template with each `{% ai %}` outside the sections in a section frame of its own, named
 * as in `letterTexts`, so the model answers it like a section.
 */
export const frameOutsideTexts = (content: string): string => {
	const sections = tagBlocks(content, "section");
	let framed = "";
	let rest = 0;
	let count = 0;
	for (const { end, start } of tagBlocks(content, "ai")) {
		if (sections.some((section) => section.start < start && end < section.end)) {
			continue;
		}
		count += 1;
		framed += `${content.slice(rest, start)}{% section id="/${count}" title="Freitext ${count}" %}${content.slice(start, end)}{% /section %}`;
		rest = end;
	}
	return framed + content.slice(rest);
};
