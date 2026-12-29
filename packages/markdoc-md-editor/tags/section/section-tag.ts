import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";

import { mergeSection } from "./section-merge";
import { SectionTagView } from "./section-tag-view";

export interface SectionTagAttrs {
	/** Stable key, e.g. of the generated text; letters, digits, - and _. */
	id: string;
	/** Label above the section; the document falls back to the id. */
	title: string | null;
	/** `"aside"` for a working view beside the letter; unset for a part of the letter. */
	type: string | null;
}

/**
 * One titled part of a document, e.g. the Anamnese of a letter:
 *
 * ```
 * {% section id="anamnese" title="Anamnese" %}
 * Inhalt
 * {% /section %}
 * ```
 *
 * Sections belong at the top level; template validation reports misplaced ones.
 * Text may stand around them, such as a letter's greeting.
 */
export const SectionTag = Node.create<SectionTagAttrs>({
	addAttributes() {
		return {
			id: {
				default: "",
				parseHTML: (element) => element.getAttribute("id") ?? "",
				renderHTML: (attributes) => ({ id: attributes.id }),
			},
			title: {
				default: null,
				parseHTML: (element) => element.getAttribute("title")?.trim() || null,
				renderHTML: (attributes) => (attributes.title ? { title: attributes.title } : {}),
			},
			type: {
				default: null,
				parseHTML: (element) => element.getAttribute("type") || null,
				renderHTML: (attributes) => (attributes.type ? { type: attributes.type } : {}),
			},
		};
	},

	// Backspace at the very start of a section joins it to the section above, like two paragraphs.
	addKeyboardShortcuts() {
		return {
			Backspace: ({ editor }) => {
				const { $from, empty } = editor.state.selection;
				if (!empty || $from.parentOffset > 0 || $from.depth < 2) {
					return false;
				}
				if ($from.node(1).type.name !== this.name || $from.index(0) === 0) {
					return false;
				}
				for (let depth = 1; depth < $from.depth; depth += 1) {
					if ($from.index(depth) > 0) {
						return false;
					}
				}
				const previous = editor.state.doc.child($from.index(0) - 1);
				return previous.type.name === this.name && mergeSection(editor, $from.before(1));
			},
		};
	},

	addNodeView() {
		return ReactNodeViewRenderer(SectionTagView);
	},

	content: "block+",
	defining: true,
	draggable: false,
	group: "block",
	isolating: true,

	name: "sectionTag",

	// Only Markdoc's editor HTML carries an id; a pasted web page section stays plain content.
	parseHTML() {
		return [{ tag: "section[id]" }];
	},

	renderHTML({ HTMLAttributes }) {
		return ["Section", mergeAttributes(HTMLAttributes), 0];
	},

	selectable: true,
});
