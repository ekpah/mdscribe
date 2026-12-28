import type { Node } from "@markdoc/markdoc";

import { roundAttribute } from "../../markdoc-config/attributes";
import { defineTag } from "../../markdoc-config/define-tag";
import type { TagVariable } from "../../markdoc-config/define-tag";
import type { VariableDomain } from "../../parse/validate-markdoc-tag-contracts";
import { identitySettings, toOptionalString } from "../../parse/variables";

const deriveInfoDomain = (node: Node): VariableDomain => {
	const { type } = node.attributes;
	if (type === "number") {
		return "number";
	}
	if (type === "date") {
		return "date";
	}
	return "text";
};

/** Inserts a value: a name, a measurement, a date or a short text. */
export default defineTag({
	attributes: {
		description: {
			required: false,
			type: String,
		},
		// Short name for display tags (rows, legends, compared values) and the input title.
		label: {
			required: false,
			type: String,
		},
		primary: {
			required: true,
			type: String,
		},
		renderUnit: {
			default: false,
			type: Boolean,
		},
		round: roundAttribute,
		source: {
			required: false,
			type: String,
		},
		type: {
			default: "string",
			matches: ["string", "number", "date"],
			type: String,
		},
		unit: {
			required: false,
			type: String,
		},
	},
	authoring:
		'{% info "patient_name" /%} inserts a value. The first positional string is the input key. Optional attributes: type="string"|"number"|"date", label (a short name such as "FEV1" shown as the field title), description, unit, round, renderUnit, and source.',
	description: "Inserts a value: a name, a measurement, a date or a short text.",
	name: "info",
	prompt: "{% info ... /%}: durch passenden Wert ersetzen; falls unbekannt: [nicht dokumentiert].",
	render: "Info",
	selfClosing: true,
	variables: (node): TagVariable[] => {
		const name = toOptionalString(node.attributes.primary);
		return name
			? [
					{
						domain: deriveInfoDomain(node),
						name,
						role: "field",
						settings: {
							...identitySettings(node),
							label: toOptionalString(node.attributes.label),
						},
					},
				]
			: [];
	},
});
