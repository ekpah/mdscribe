import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ReactNodeViewRenderer } from "@tiptap/react";

import {
	parseRoundAttribute,
	renderRoundAttribute,
	serializeRoundAttribute,
} from "../../editor-helpers/round-attribute";
import { InfoTagView } from "./info-tag-view";

// `variable` remains part of the runtime attributes contract used by the view.
export interface InfoTagAttrs {
	/**
	 * The primary text value for the info tag
	 */
	primary: string | null;
	/**
	 * Optional value type
	 */
	type: "string" | "number" | "date" | null;
	/**
	 * Optional unit to render with the value
	 */
	unit: string | null;
	/**
	 * Optional description for helper text/tooling
	 */
	description: string | null;
	/** Optional short name for display tags and the input title */
	label: string | null;
	/**
	 * Optional source metadata used by upstream value-population flows
	 */
	source: string | null;
	/**
	 * Whether the unit should be rendered inline
	 */
	renderUnit: boolean;
	/** Number of decimal places, or false to disable rounding. */
	round: number | false | null;
	/**
	 * Optional variable name for dynamic content
	 */
	variable: string | null;
}

export const InfoTag = Node.create<InfoTagAttrs>({
	addAttributes() {
		return {
			description: {
				default: null,
				parseHTML: (element) => element.getAttribute("description"),
				renderHTML: (attributes) => ({
					description: attributes.description,
				}),
			},
			label: { default: null, parseHTML: (element) => element.getAttribute("label") },
			primary: {
				default: null,
				parseHTML: (element) => element.getAttribute("primary"),
				renderHTML: (attributes) => ({
					primary: attributes.primary,
				}),
			},
			renderUnit: {
				default: false,
				parseHTML: (element) => {
					const rawValue = element.getAttribute("renderunit") ?? element.getAttribute("renderUnit");
					return rawValue === "true";
				},
				renderHTML: (attributes) => ({
					renderUnit: attributes.renderUnit ? "true" : null,
				}),
			},
			round: {
				default: null,
				parseHTML: parseRoundAttribute,
				renderHTML: (attributes) => ({
					round: renderRoundAttribute(attributes.round),
				}),
			},
			source: {
				default: null,
				parseHTML: (element) => element.getAttribute("source"),
				renderHTML: (attributes) => ({
					source: attributes.source,
				}),
			},
			type: {
				default: null,
				parseHTML: (element) => element.getAttribute("type"),
				renderHTML: (attributes) => ({
					type: attributes.type,
				}),
			},
			unit: {
				default: null,
				parseHTML: (element) => element.getAttribute("unit"),
				renderHTML: (attributes) => ({
					unit: attributes.unit,
				}),
			},
		};
	},

	addNodeView() {
		return ReactNodeViewRenderer(InfoTagView);
	},

	atom: true,
	draggable: false,
	group: "inline",
	inline: true,
	isolating: true,

	name: "infoTag",

	parseHTML() {
		return [
			{
				tag: "Info",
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
		return [
			"Info",
			mergeAttributes(HTMLAttributes, {
				primary: node.attrs.primary,
			}),
		];
	},
	renderText({ node }: { node: ProseMirrorNode }) {
		const labelAttribute = node.attrs.label ? ` label=${JSON.stringify(node.attrs.label)}` : "";
		const descriptionAttribute = node.attrs.description
			? ` description=${JSON.stringify(node.attrs.description)}`
			: "";
		const typeAttribute = node.attrs.type ? ` type=${JSON.stringify(node.attrs.type)}` : "";
		const unitAttribute = node.attrs.unit ? ` unit=${JSON.stringify(node.attrs.unit)}` : "";
		const roundAttribute = serializeRoundAttribute(node.attrs.round);
		const renderUnitAttribute = node.attrs.renderUnit ? " renderUnit=true" : "";
		const sourceAttribute = node.attrs.source ? ` source=${JSON.stringify(node.attrs.source)}` : "";
		return `{% info ${JSON.stringify(node.attrs.primary ?? "")}${labelAttribute}${descriptionAttribute}${typeAttribute}${unitAttribute}${roundAttribute}${renderUnitAttribute}${sourceAttribute} /%}`;
	},

	selectable: true,
});
