import { getHTMLFromFragment } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";

/**
 * Turns a selection into valid block content for a container tag: whole blocks
 * keep their type, while inline runs (a marked phrase) become a paragraph.
 */
export const toBlockContent = (fragment: Fragment): JSONContent[] => {
	const blocks: JSONContent[] = [];
	let inline: JSONContent[] = [];
	const flushInline = () => {
		if (inline.length > 0) {
			blocks.push({ content: inline, type: "paragraph" });
			inline = [];
		}
	};

	for (let index = 0; index < fragment.childCount; index += 1) {
		const child = fragment.child(index);
		if (child.isBlock) {
			flushInline();
			blocks.push(child.toJSON() as JSONContent);
		} else {
			inline.push(child.toJSON() as JSONContent);
		}
	}
	flushInline();

	return blocks;
};

/**
 * The marked content of a branching tag (switch, condition) seeds its first
 * case rather than its primary: a marked phrase is the text of one option, not
 * the variable that selects between them. Case content is inline, so marked
 * blocks are joined with line breaks.
 */
export const getFirstCaseFromSelection = (editor: Editor): { content: string; text: string } => {
	const { doc, schema, selection } = editor.state;
	if (selection.empty) {
		return { content: "...", text: "..." };
	}
	const fragment = doc.slice(selection.from, selection.to).content;
	const lineBreak = schema.nodes.hardBreak?.create();
	const nodes: ProseMirrorNode[] = [];
	for (let index = 0; index < fragment.childCount; index += 1) {
		const child = fragment.child(index);
		if (child.isInline) {
			nodes.push(child);
			continue;
		}
		if (index > 0 && lineBreak) {
			nodes.push(lineBreak);
		}
		child.descendants((node) => {
			if (node.isInline) {
				nodes.push(node);
			}
			return !node.isInline;
		});
	}
	return {
		content: getHTMLFromFragment(Fragment.fromArray(nodes), schema),
		text: doc.textBetween(selection.from, selection.to, " ").trim(),
	};
};
