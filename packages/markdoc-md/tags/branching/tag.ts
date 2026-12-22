import { Tag } from "@markdoc/markdoc";
import type { Config, Node } from "@markdoc/markdoc";

import { defineTag } from "../../markdoc-config/define-tag";
import type { TagVariable } from "../../markdoc-config/define-tag";
import type { VariableType } from "../../parse/validate-markdoc-tag-contracts";
import { identitySettings, toOptionalString } from "../../parse/variables";
import { checkSources } from "../../sources/check-sources";
import {
	branchingMessage,
	checkConditions,
	checkOrphanCases,
	checkSwitches,
	immediateCases,
} from "./checks";

export type { BranchingDiagnostic, CaseConditionIssue } from "./checks";

/**
 * Whether a switch's `type` makes it a yes/no choice. Older templates wrote
 * `type="checkbox"` for the same thing, which still reads as `boolean`.
 */
const isBooleanSwitch = (type: unknown): boolean => type === "boolean" || type === "checkbox";

/** A switch chooses one of its options (`enum`), or with `type="boolean"` yes or no. */
const switchTypeOf = (node: Node): VariableType =>
	isBooleanSwitch(node.attributes.type) ? "boolean" : "enum";

/**
 * Keeps only a switch's or condition's own cases and gives each its position,
 * so first-match selection is stable in every renderer.
 */
const transformBranchingTag = (render: "Condition" | "Switch") => (node: Node, config: Config) => {
	node.children = immediateCases(node);
	for (const [index, caseNode] of node.children.entries()) {
		caseNode.attributes.index = index;
	}
	const attributes = node.transformAttributes(config);
	// Renderers and input extraction see the current form: `boolean` or no type.
	// An invalid `number` stays, so they can treat the switch as invalid.
	if (render === "Switch" && attributes.type !== "number") {
		if (isBooleanSwitch(attributes.type)) {
			attributes.type = "boolean";
		} else {
			delete attributes.type;
		}
	}
	return new Tag(render, attributes, node.transformChildren(config));
};

/** Text, paragraphs and tags, of which only the cases render. */
const BRANCH_CONTENT = ["tag", "text", "paragraph", "inline"] as const;

/** Shows the case of the selected option of a categorical variable. */
const switchTag = defineTag({
	attributes: {
		description: { required: false, type: String },
		// Short name for the selector's chip, menu title and input title.
		label: { required: false, type: String },
		primary: { required: true, type: [String, Array] },
		source: { required: false, type: String },
		// Only "boolean" is written now. Older templates still read: "checkbox" as
		// "boolean" and "string" as no type; validation suggests the new form.
		type: {
			required: false,
			type: String,
			validate(value) {
				if (value === "boolean") {
					return [];
				}
				const legacy = { checkbox: 'Write type="boolean".', string: "Leave out type." }[
					String(value)
				];
				return [
					legacy
						? {
								id: "switch-type-legacy",
								level: "warning",
								message: `Switch type '${value}' is outdated. ${legacy}`,
							}
						: {
								id: "attribute-value-invalid",
								level: "error",
								message: `Attribute 'type' must match one of ["boolean"] or be left out, not "${value}".`,
							},
				];
			},
		},
		unit: { required: false, type: String },
	},
	authoring:
		'{% switch "smoking" %}{% case "current" %}Smoker{% /case %}{% case "never" %}Non-smoker{% /case %}{% /switch %} shows the case of the selected option. A switch chooses one of its options; for a yes/no choice write {% switch "smoker" type="boolean" %} with {% case "true" %} and {% case "false" %}. type is "boolean" or left out. A keyed case may carry a numeric value for calculations, e.g. {% case "severe" value=3 %}; when a formula uses a switch with options, every option needs a value (on at least one occurrence of that switch). Boolean cases count as 1 and 0 unless a case sets its own value. A {% case default=true %} case is only a text fallback and has no value. Never use type="number" or several fields in a switch; use condition instead.',
	check: ({ nodes }) => [...checkSwitches(nodes), ...checkSources(nodes)],
	content: [...BRANCH_CONTENT],
	description: "Shows the case of the selected option of a categorical variable.",
	message: branchingMessage,
	name: "switch",
	prompt:
		'{% switch ... %}{% case ... %}{% /switch %}: nur Text des passenden case ausgeben; passt keine Option, den default-Fall (falls vorhanden); falls unklar: [nicht dokumentiert]. Bei {% switch ... type="boolean" %}: case "true" für wahr, case "false" für falsch verwenden.',
	render: "Switch",
	selfClosing: false,
	transform: transformBranchingTag("Switch"),
	variables: (node): TagVariable[] => {
		const name = toOptionalString(node.attributes.primary);
		return name
			? [
					{
						type: switchTypeOf(node),
						name,
						options:
							switchTypeOf(node) === "enum"
								? immediateCases(node)
										.map((caseNode) => toOptionalString(caseNode.attributes.primary))
										.filter((key): key is string => key !== undefined && key !== "")
								: undefined,
						role: "selector",
						settings: {
							...identitySettings(node),
							label: toOptionalString(node.attributes.label),
						},
					},
				]
			: [];
	},
});

/** Shows the first case whose numeric comparisons all match. */
const conditionTag = defineTag({
	attributes: {
		description: { required: false, type: String },
		primary: { required: true, type: [String, Array] },
		source: { required: false, type: String },
		unit: { required: false, type: String },
	},
	authoring:
		'{% condition "age" %}{% case gte=18 %}Adult{% /case %}{% case default=true %}Minor{% /case %}{% /condition %} chooses content by numeric comparison: eq, gt, gte, lt, lte. All comparisons of a case must match (AND); the first matching case is shown, so write OR as separate cases; default=true is last and has no comparisons. For several fields use an array primary and one value per field, with null to skip a field: {% condition ["ivsd", "lvpwd"] %}{% case gt=[11,null] %}hypertrophiert{% /case %}{% case gt=[null,11] %}hypertrophiert{% /case %}{% case default=true %}normal{% /case %}{% /condition %}. Condition cases never have a value or a key. Fields a condition compares may be declared elsewhere or not at all (they become number inputs).',
	check: ({ nodes }) => [...checkConditions(nodes), ...checkSources(nodes)],
	content: [...BRANCH_CONTENT],
	description: "Shows the first case whose numeric comparisons all match.",
	message: branchingMessage,
	name: "condition",
	prompt:
		"{% condition ... %}{% case ... %}{% /condition %}: Zahlenvergleich (eq =, gt >, gte ≥, lt <, lte ≤); nur den Text des ersten Falls ausgeben, dessen Vergleiche alle zutreffen, sonst den default-Fall. Bei einer Feldliste gilt je Feld ein Wert, null bedeutet beliebig. Fehlen die verglichenen Werte: [nicht dokumentiert].",
	render: "Condition",
	selfClosing: false,
	transform: transformBranchingTag("Condition"),
	variables: (node): TagVariable[] => {
		const { primary } = node.attributes;
		// Each member of an array condition is a numeric variable; group metadata stays local.
		if (Array.isArray(primary)) {
			return primary
				.filter((name): name is string => typeof name === "string" && name.trim() !== "")
				.map((name) => ({ type: "number", name, role: "selector", settings: {} }));
		}
		const name = toOptionalString(primary);
		return name
			? [{ type: "number", name, role: "selector", settings: identitySettings(node) }]
			: [];
	},
});

/** One option of a switch or one comparison of a condition. */
const caseTag = defineTag({
	attributes: {
		// Marks the fallback case. Matches when no previous case matched,
		// including an unset value.
		default: { required: false, type: Boolean },
		// Numeric comparisons of condition cases. Multiple operators on one
		// case combine conjunctively (gte=4 lt=10); arrays align with an
		// array primary, with null skipping a member (gt=[11,null]).
		eq: { required: false, type: [Number, Array] },
		gt: { required: false, type: [Number, Array] },
		gte: { required: false, type: [Number, Array] },
		// Internal: position within the parent switch or condition, injected
		// by its transform so first-match selection is stable.
		index: { required: false, type: Number },
		lt: { required: false, type: [Number, Array] },
		lte: { required: false, type: [Number, Array] },
		primary: { render: true, type: String },
		value: { required: false, type: Number },
	},
	check: ({ all, nodes }) => checkOrphanCases(nodes, all),
	description: "One option of a switch or one comparison of a condition.",
	message: branchingMessage,
	name: "case",
	// Cases contain rich Markdown and arbitrarily nested template tags.
	render: "Case",
});

/** `switch`, `condition` and the `case` tag both of them own. */
export default [switchTag, conditionTag, caseTag];
