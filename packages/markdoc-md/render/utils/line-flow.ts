import { Tag } from "@markdoc/markdoc";
import type { Config, Node, RenderableTreeNode } from "@markdoc/markdoc";

import { definitionOf } from "../../markdoc-config/define-tag";

/**
 * Where a block of a `lineFlow` tag (see `TagDefinition`), such as `details`,
 * continues the surrounding lines instead of starting a new paragraph. Derived
 * from the source layout: a block written directly below or above a paragraph or
 * another such block, without a blank line between them, reads as one more line
 * of that block.
 */
export interface LineFlow {
	joinNext: boolean;
	joinPrevious: boolean;
}

const JOIN_PREVIOUS = "joinPrevious";
const JOIN_NEXT = "joinNext";

const isLineFlowTag = (node: Node | undefined, config: Config): node is Node =>
	node?.type === "tag" && Boolean(definitionOf(config.tags?.[node.tag ?? ""])?.lineFlow);

/** Only line-based blocks share a line flow; lists, headings, and tables keep their spacing. */
const sharesLineFlow = (node: Node | undefined, config: Config): node is Node =>
	node?.type === "paragraph" || isLineFlowTag(node, config);

/** First source line of a node, and the line directly after its last line. */
const startLine = (node: Node): number | undefined => node.lines[0];
const endLine = (node: Node): number | undefined => node.lines.at(-1);

/**
 * Marks every block of a `lineFlow` tag in the tree with its line flow. Must run
 * on the whole document before transforming, because a tag transform cannot see
 * its siblings. The marks live on the AST node, not in the tag schema, so
 * authors cannot set them.
 */
export const markLineFlow = (document: Node, config: Config): void => {
	for (const parent of [document, ...document.walk()]) {
		for (const [index, child] of parent.children.entries()) {
			if (!isLineFlowTag(child, config) || child.inline) {
				continue;
			}
			const previous = parent.children[index - 1];
			const next = parent.children[index + 1];
			child.attributes[JOIN_PREVIOUS] =
				sharesLineFlow(previous, config) &&
				endLine(previous) !== undefined &&
				endLine(previous) === startLine(child);
			child.attributes[JOIN_NEXT] =
				sharesLineFlow(next, config) &&
				startLine(next) !== undefined &&
				startLine(next) === endLine(child);
		}
	}
};

/** Reads the marks written by `markLineFlow`; unmarked blocks keep their spacing. */
export const readLineFlow = (node: Node): LineFlow => ({
	joinNext: node.attributes[JOIN_NEXT] === true,
	joinPrevious: node.attributes[JOIN_PREVIOUS] === true,
});

/** Render names of the config's `lineFlow` tags. */
const lineFlowRenderNames = (config: Config): Set<string> =>
	new Set(
		Object.values(config.tags ?? {}).flatMap((schema) =>
			definitionOf(schema)?.lineFlow && typeof schema.render === "string" ? [schema.render] : [],
		),
	);

const isRenderedParagraph = (node: RenderableTreeNode | undefined): node is Tag =>
	Tag.isTag(node) && node.name === "p";

/** A paragraph without visible content: an explicit `&nbsp;` line or an editor's empty line. */
const isEmptyLineParagraph = (node: RenderableTreeNode | undefined): boolean =>
	isRenderedParagraph(node) &&
	node.children.every((child) => typeof child === "string" && /^\s*$/u.test(child));

/**
 * Line blocks render as consecutive lines, so the blank source line between two
 * of them becomes one real empty line, in both editor and template output.
 * Paragraph breaks therefore stay visible, while explicit empty lines and
 * blocks joined to their neighbour (no blank line) add none.
 */
export const showLineGapsAsEmptyLines = (tree: RenderableTreeNode, config: Config): void => {
	const flowNames = lineFlowRenderNames(config);
	const isFlowBlock = (node: RenderableTreeNode | undefined): node is Tag =>
		Tag.isTag(node) && flowNames.has(node.name);
	const isLineBlock = (node: RenderableTreeNode | undefined): node is Tag =>
		isRenderedParagraph(node) || isFlowBlock(node);
	// Between two flow blocks, the first one's joinNext decides.
	const isJoined = (previous: Tag, next: Tag): boolean =>
		isFlowBlock(previous)
			? previous.attributes.joinNext === true
			: isFlowBlock(next) && next.attributes.joinPrevious === true;

	const visit = (node: RenderableTreeNode): void => {
		if (!Tag.isTag(node)) {
			return;
		}
		const children: RenderableTreeNode[] = [];
		let previous: RenderableTreeNode | undefined;
		for (const child of node.children) {
			visit(child);
			if (
				isLineBlock(previous) &&
				isLineBlock(child) &&
				!isEmptyLineParagraph(previous) &&
				!isEmptyLineParagraph(child) &&
				!isJoined(previous, child)
			) {
				children.push(new Tag("p"));
			}
			children.push(child);
			previous = child;
		}
		for (const child of children) {
			if (isFlowBlock(child)) {
				const {
					joinNext: _joinNext,
					joinPrevious: _joinPrevious,
					...attributes
				} = child.attributes;
				child.attributes = attributes;
			}
		}
		node.children = children;
	};
	visit(tree);
};
