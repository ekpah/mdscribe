// Custom TipTap extension that adds Markdoc tags to the editor.

import { Extension } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";

import { getMarkdocEditorPlugins } from "../plugins";
import { tagEditors } from "../tags/catalog";
import { TagGapCaret } from "./tag-gap-caret";

export const shouldInsertLineBreak = (state: EditorState): boolean => {
	const { $from } = state.selection;
	if ($from.parent.type.name !== "paragraph") {
		return false;
	}
	// Enter must still create/exit list items, rather than insert a line inside one.
	for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
		if ($from.node(depth).type.name === "listItem") {
			return false;
		}
	}
	return true;
};

/**
 * The Markdoc extension adds the nodes and marks of every tag folder in
 * `tags/` (see `tags/catalog.ts`) and of the registered plugins.
 */
export const MarkdocMD = Extension.create({
	addKeyboardShortcuts() {
		return {
			Enter: () =>
				shouldInsertLineBreak(this.editor.state) ? this.editor.commands.setHardBreak() : false,
		};
	},

	addExtensions() {
		return [
			...tagEditors.flatMap((editor) => editor.extensions),
			...getMarkdocEditorPlugins().flatMap((plugin) => plugin.extensions),
			TagGapCaret,
		];
	},

	name: "markdoc-md",
});
