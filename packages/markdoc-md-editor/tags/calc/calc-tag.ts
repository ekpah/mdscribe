import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ReactNodeViewRenderer } from "@tiptap/react";

import type { CalcComponent } from "../../editor-helpers/calc-components";
import { parseCalcComponents, renderCalcComponentHtml } from "../../editor-helpers/calc-components";
import { nodeToMarkdoc } from "../../editor-helpers/cases";
import { parseRoundAttribute, renderRoundAttribute } from "../../editor-helpers/round-attribute";
import { CalcTagView } from "./calc-tag-view";

export interface CalcTagAttrs {
	/** Inputs explicitly contained by and referenced from the formula. */
	components: CalcComponent[];
	description: string | null;
	/** Optional short name for display tags and the input title. */
	label: string | null;
	source: string | null;
	/**
	 * Optional display key for the calculated value
	 */
	primary: string | null;
	/**
	 * The formula to calculate the value
	 */
	formula: string | null;
	/**
	 * Optional unit for the calculated value
	 */
	unit: string | null;
	/**
	 * Whether the unit should be rendered inline
	 */
	renderUnit: boolean;
	/** Number of decimal places, or false to disable rounding. */
	round: number | false | null;
}

export const CalcTag = Node.create<CalcTagAttrs>({
	addAttributes() {
		return {
			components: {
				default: [],
				renderHTML: () => ({}),
			},
			description: { default: null, parseHTML: (element) => element.getAttribute("description") },
			label: { default: null, parseHTML: (element) => element.getAttribute("label") },
			formula: {
				default: null,
				parseHTML: (element) => element.getAttribute("formula"),
				renderHTML: (attributes) => ({
					formula: attributes.formula,
				}),
			},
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
			source: { default: null, parseHTML: (element) => element.getAttribute("source") },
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
		return ReactNodeViewRenderer(CalcTagView);
	},
	atom: true,
	draggable: false,
	group: "inline",
	inline: true,

	name: "calcTag",

	parseHTML() {
		return [
			{
				getAttrs: (element) =>
					element instanceof HTMLElement ? { components: parseCalcComponents(element) } : false,
				tag: "Calc",
			},
			{
				getAttrs: (element) =>
					element instanceof HTMLElement ? { components: parseCalcComponents(element) } : false,
				tag: "Score",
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
		const components = Array.isArray(node.attrs.components)
			? (node.attrs.components as CalcComponent[])
			: [];
		return [
			"Calc",
			mergeAttributes(HTMLAttributes, {
				formula: node.attrs.formula,
				primary: node.attrs.primary,
				renderUnit: node.attrs.renderUnit ? "true" : null,
				round: renderRoundAttribute(node.attrs.round),
				unit: node.attrs.unit,
			}),
			...components.map(renderCalcComponentHtml),
		];
	},

	renderText({ node }: { node: ProseMirrorNode }) {
		return nodeToMarkdoc(node);
	},

	selectable: true,
});
