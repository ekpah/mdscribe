import { Node } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ReactNodeViewRenderer } from "@tiptap/react";

import type { SwitchCase, SwitchTagType } from "../../editor-helpers/cases";
import {
	nodeToMarkdoc,
	parseCaseElements,
	readTagPrimary,
	renderBranchingTagHtml,
	toBranchingAttrs,
} from "../../editor-helpers/cases";
import { SwitchTagView } from "./switch-tag-view";

const parseSwitchTagType = (rawType: string | null): SwitchTagType | null => {
	if (rawType === "string" || rawType === "boolean" || rawType === "number") {
		return rawType;
	}
	if (rawType === "checkbox") {
		return "boolean";
	}
	return null;
};

export interface SwitchTagAttrs {
	/**
	 * The primary text value for the switch tag (e.g., the variable to switch on)
	 */
	primary: string | string[] | null;
	/**
	 * Optional switch type for semantics/rendering.
	 */
	type: SwitchTagType | null;
	/**
	 * Optional source metadata used by upstream value-population flows.
	 */
	source: string | null;
	unit: string | null;
	description: string | null;
	/** Optional short display name for the selector. */
	label: string | null;
	/**
	 * Cases to render within the switch tag
	 */
	cases: SwitchCase[];
}

export const SwitchTag = Node.create<SwitchTagAttrs>({
	addAttributes() {
		return {
			description: { default: null, parseHTML: (element) => element.getAttribute("description") },
			label: { default: null, parseHTML: (element) => element.getAttribute("label") },
			unit: { default: null, parseHTML: (element) => element.getAttribute("unit") },
			cases: {
				default: [],
				parseHTML: parseCaseElements,
				renderHTML: () => ({}),
			},
			primary: { default: null, parseHTML: readTagPrimary },
			source: {
				default: null,
				parseHTML: (element) => element.getAttribute("source"),
				renderHTML: (attributes) => ({
					source: attributes.source,
				}),
			},
			type: {
				default: null,
				parseHTML: (element) => {
					const rawType = element.getAttribute("type");
					return parseSwitchTagType(rawType);
				},
				renderHTML: (attributes) => ({
					type: attributes.type,
				}),
			},
		};
	},

	addNodeView() {
		return ReactNodeViewRenderer(SwitchTagView);
	},
	atom: true,
	draggable: false,
	group: "inline",
	inline: true,
	isolating: true,

	name: "switchTag",

	parseHTML() {
		return [
			{
				getContent: () => Fragment.empty,
				tag: "Switch",
			},
		];
	},

	renderHTML({
		HTMLAttributes,
		node,
	}: {
		HTMLAttributes: Record<string, string>;
		node: ProseMirrorNode;
	}) {
		return renderBranchingTagHtml("Switch", toBranchingAttrs(node), HTMLAttributes);
	},
	renderText({ node }: { node: ProseMirrorNode }) {
		return nodeToMarkdoc(node);
	},

	selectable: true,
});
