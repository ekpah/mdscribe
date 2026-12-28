import { Node } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ReactNodeViewRenderer } from "@tiptap/react";

import { nodeToMarkdoc } from "../../editor-helpers/cases";
import { ListTagView } from "./list-tag-view";

export interface ListTagAttrs {
	/** The list variable; fields inside are entry fields. */
	primary: string;
	/** Name of one entry, such as "Polyp". */
	label: string | null;
	description: string | null;
	source: string | null;
	/** Text between two entries, spaces included. */
	join: string | null;
	/** The format of one entry as editor HTML, edited like a switch case. */
	content: string;
}

const optionalAttribute = (name: string) => ({
	default: null,
	// Not trimmed: `join` keeps its spaces.
	parseHTML: (element: HTMLElement) => element.getAttribute(name) || null,
	renderHTML: (attributes: Record<string, unknown>) =>
		attributes[name] ? { [name]: attributes[name] } : {},
});

const decodeContent = (value: string | null): string => {
	if (!value) {
		return "";
	}
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/**
 * Content repeated once per entry of a list variable. Like a switch, the tag is
 * a chip in the text whose content opens below it:
 *
 * ```
 * Abgetragen wurden {% list "polypen" label="Polyp" %}{% info "groesse" /%} mm, {% /list %}…
 * ```
 */
export const ListTag = Node.create<ListTagAttrs>({
	addAttributes() {
		return {
			content: {
				default: "",
				parseHTML: (element) =>
					decodeContent(element.getAttribute("data-content")) || element.innerHTML,
				renderHTML: (attributes) => ({
					"data-content": encodeURIComponent(String(attributes.content ?? "")),
				}),
			},
			description: optionalAttribute("description"),
			join: optionalAttribute("join"),
			label: optionalAttribute("label"),
			primary: {
				default: "",
				parseHTML: (element) => element.getAttribute("primary") ?? "",
				renderHTML: (attributes) => ({ primary: attributes.primary }),
			},
			source: optionalAttribute("source"),
		};
	},

	addNodeView() {
		return ReactNodeViewRenderer(ListTagView);
	},
	atom: true,
	draggable: false,
	group: "inline",
	inline: true,
	isolating: true,

	name: "listTag",

	parseHTML() {
		return [{ getContent: () => Fragment.empty, tag: "List" }];
	},

	renderHTML({ HTMLAttributes }) {
		return ["List", HTMLAttributes];
	},
	renderText({ node }: { node: ProseMirrorNode }) {
		return nodeToMarkdoc(node);
	},

	selectable: true,
});
