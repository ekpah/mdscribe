import type { Node } from "@markdoc/markdoc";

import { roundAttribute } from "../../markdoc-config/attributes";
import { defineTag } from "../../markdoc-config/define-tag";
import type { TagVariable } from "../../markdoc-config/define-tag";
import type { VariableType } from "../../parse/validate-markdoc-tag-contracts";
import { identitySettings, toOptionalString } from "../../parse/variables";
import { checkSources } from "../../sources/check-sources";

/** The value type an info tag declares: its `type` attribute, `string` unless `number` or `date`. */
const valueTypeOf = ({ attributes: { type } }: Node): VariableType =>
	type === "number" || type === "date" ? type : "string";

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
	check: ({ nodes }) => checkSources(nodes),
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
						type: valueTypeOf(node),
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
