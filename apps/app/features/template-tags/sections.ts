import { parse } from "@markdoc/markdoc";
import type { Node } from "@markdoc/markdoc";
import type { MarkdocTemplateDiagnostic } from "markdoc-md/parse";

/** One `{% section %}` of a template. */
export interface TemplateSection {
	id: string;
	title: string;
}

/** An aside section: a working view rendered above the letter part `before` (or after the last part). */
export interface TemplateAside extends TemplateSection {
	before?: string;
}

const isSection = (node: Node): boolean => node.type === "tag" && node.tag === "section";

/**
 * `{% section type="aside" %}`: a working view beside the letter, e.g. graphics or
 * reference values. It is rendered from the inputs, never generated, sent to the
 * model or copied. A section without `type` is a part of the letter ("text").
 */
export const isAsideSection = (node: Node): boolean =>
	isSection(node) && node.attributes.type === "aside";

const toTemplateSection = (node: Node): TemplateSection => {
	const id = typeof node.attributes.id === "string" ? node.attributes.id : "";
	const title = typeof node.attributes.title === "string" ? node.attributes.title.trim() : "";
	return { id, title: title || id };
};

const topLevelSections = (content: string): Node[] =>
	parse(content).children.filter(
		(node) => isSection(node) && typeof node.attributes.id === "string" && node.attributes.id,
	);

/**
 * The letter parts of a template in order, or `[]` for a template without them.
 * Only text sections count; asides are never generated (see `getTemplateAsides`).
 */
export const getTemplateSections = (content: string): TemplateSection[] => {
	const sections = topLevelSections(content)
		.filter((node) => !isAsideSection(node))
		.map(toTemplateSection);
	// A document has two or more sections or none; a sole section is plain text.
	return sections.length >= 2 ? sections : [];
};

/** The asides of a multi-part template, each with the letter part it sits above. */
export const getTemplateAsides = (content: string): TemplateAside[] => {
	if (getTemplateSections(content).length === 0) {
		return [];
	}
	const asides: TemplateAside[] = [];
	let pending: TemplateAside[] = [];
	for (const node of topLevelSections(content)) {
		if (isAsideSection(node)) {
			pending.push(toTemplateSection(node));
			continue;
		}
		const before = toTemplateSection(node).id;
		asides.push(...pending.map((aside) => ({ ...aside, before })));
		pending = [];
	}
	return [...asides, ...pending];
};

const SECTION_BLOCK = /\{%\s*section\b([^%]*?)%\}([\s\S]*?)\{%\s*\/section\s*%\}/gu;
const OPEN_SECTION = /\{%\s*section\b([^%]*?)%\}([\s\S]*)$/u;
const SECTION_ID = /(?:\bid=\s*"([^"]*)"|#([\w-]+))/u;
// A section with the blank lines after it, so a removed aside leaves no gap.
const SECTION_BLOCK_WITH_GAP = /\{%\s*section\b([^%]*?)%\}[\s\S]*?\{%\s*\/section\s*%\}\s*/gu;
const ASIDE_TYPE = /\btype=\s*"aside"/u;

const readSectionId = (attributes: string): string => {
	const match = SECTION_ID.exec(attributes);
	return match?.[1] ?? match?.[2] ?? "";
};

/**
 * Section texts of a (possibly still streaming) model response, keyed by id.
 * Text outside sections is ignored; a trailing section without its closing tag
 * is included as it grows. A partial closing tag at the very end is held back.
 * Aside sections are never model output and are skipped unless `asides` is set,
 * as when splitting a template into the sources of its parts.
 */
export const splitSectionOutput = (
	output: string,
	{ asides = false }: { asides?: boolean } = {},
): Record<string, string> => {
	const sections: Record<string, string> = {};
	const read = (attributes: string) =>
		!asides && ASIDE_TYPE.test(attributes) ? "" : readSectionId(attributes);
	let rest = 0;
	for (const match of output.matchAll(SECTION_BLOCK)) {
		const id = read(match[1] ?? "");
		if (id) {
			sections[id] = (match[2] ?? "").trim();
		}
		rest = (match.index ?? 0) + match[0].length;
	}
	const open = OPEN_SECTION.exec(output.slice(rest));
	const id = open ? read(open[1] ?? "") : "";
	if (open && id) {
		sections[id] = (open[2] ?? "").replace(/\{%[^%]*%?$/u, "").trim();
	}
	return sections;
};

/** The template without its aside sections, as the model sees it. */
export const removeAsideSections = (content: string): string =>
	content.replaceAll(SECTION_BLOCK_WITH_GAP, (block, attributes: string) =>
		ASIDE_TYPE.test(attributes) ? "" : block,
	);

/** An empty line between sections, such as the editor's `&nbsp;` paragraph, is not content (trim drops U+00A0). */
const isBlankParagraph = (node: Node): boolean =>
	node.type === "paragraph" &&
	[...node.walk()].every(
		(child) =>
			child.type === "inline" ||
			child.type === "softbreak" ||
			child.type === "hardbreak" ||
			(child.type === "text" && !String(child.attributes.content ?? "").trim()),
	);

const sectionError = (id: string, node: Node, message: string): MarkdocTemplateDiagnostic => ({
	code: "markdoc-schema",
	id,
	location: node.location,
	message,
	severity: "error",
});

/**
 * Sections divide a whole document: they sit at the top level, have unique ids,
 * and once a template has one, all of its content belongs to a section.
 */
export const validateTemplateSections = (content: string): MarkdocTemplateDiagnostic[] => {
	const ast = parse(content);
	const diagnostics: MarkdocTemplateDiagnostic[] = [];
	const topLevel = new Set(ast.children.filter(isSection));
	for (const node of ast.walk()) {
		if (isSection(node) && !topLevel.has(node)) {
			diagnostics.push(
				sectionError(
					"section-nested",
					node,
					"Sections must be at the top level, not inside other tags, lists or sections.",
				),
			);
		}
	}
	if (topLevel.size === 0) {
		return diagnostics;
	}
	const seen = new Set<string>();
	for (const node of topLevel) {
		const { id } = node.attributes;
		if (typeof id !== "string") {
			continue;
		}
		if (seen.has(id)) {
			diagnostics.push(
				sectionError(
					"section-duplicate-id",
					node,
					`The section id '${id}' is used more than once.`,
				),
			);
		}
		seen.add(id);
	}
	for (const node of ast.children) {
		if (!isSection(node) && !isBlankParagraph(node)) {
			diagnostics.push(
				sectionError(
					"section-content-outside",
					node,
					"Content outside a section is never generated. Move it into a section.",
				),
			);
		}
	}
	return diagnostics;
};
