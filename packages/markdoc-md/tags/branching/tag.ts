import { Tag } from "@markdoc/markdoc";
import type { Config, Node } from "@markdoc/markdoc";

import { defineTag } from "../../markdoc-config/define-tag";
import type { TagVariable } from "../../markdoc-config/define-tag";
import type { VariableDomain } from "../../parse/validate-markdoc-tag-contracts";
import { identitySettings, toOptionalString } from "../../parse/variables";
import {
	branchingMessage,
	checkConditions,
	checkOrphanCases,
	checkSwitches,
	immediateCases,
} from "./checks";

export type { BranchingDiagnostic, CaseConditionIssue } from "./checks";

/** Derives the value domain a single (categorical) switch occurrence declares. */
export const deriveSwitchDomain = (node: Node): VariableDomain =>
	node.attributes.type === "boolean" || node.attributes.type === "checkbox" ? "boolean" : "enum";

/**
 * Keeps only a switch's or condition's own cases and gives each its position,
 * so first-match selection is stable in every renderer.
 */
const transformBranchingTag = (render: "Condition" | "Switch") => (node: Node, config: Config) => {
	node.children = immediateCases(node);
	for (const [index, caseNode] of node.children.entries()) {
		caseNode.attributes.index = index;
	}
	return new Tag(render, node.transformAttributes(config), node.transformChildren(config));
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
		type: {
			matches: ["string", "boolean", "checkbox"],
			required: false,
			type: String,
		},
		unit: { required: false, type: String },
	},
	authoring:
		'{% switch "smoking" type="checkbox" %}{% case "true" %}Smoker{% /case %}{% case "false" %}Non-smoker{% /case %}{% /switch %} shows the case of the selected option. Switches are categorical only: type is string (default), boolean, or checkbox. A keyed case may carry a numeric value for calculations, e.g. {% case "severe" value=3 %}; when a formula uses a string switch, every option needs a value (on at least one occurrence of that switch). Checkbox and boolean cases count as 1 and 0 unless a case sets its own value. A {% case default=true %} case is only a text fallback and has no value. Never use type="number" or several fields in a switch; use condition instead.',
	check: ({ nodes }) => checkSwitches(nodes),
	content: [...BRANCH_CONTENT],
	description: "Shows the case of the selected option of a categorical variable.",
	message: branchingMessage,
	name: "switch",
	prompt:
		'{% switch ... %}{% case ... %}{% /switch %}: nur Text des passenden case ausgeben; passt keine Option, den default-Fall (falls vorhanden); falls unklar: [nicht dokumentiert]. Bei {% switch ... type="boolean" %} oder type="checkbox": case "true" für wahr, case "false" für falsch verwenden.',
	render: "Switch",
	selfClosing: false,
	transform: transformBranchingTag("Switch"),
	variables: (node): TagVariable[] => {
		const name = toOptionalString(node.attributes.primary);
		return name
			? [
					{
						domain: deriveSwitchDomain(node),
						name,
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
	check: ({ nodes }) => checkConditions(nodes),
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
				.map((name) => ({ domain: "number", name, role: "selector", settings: {} }));
		}
		const name = toOptionalString(primary);
		return name
			? [{ domain: "number", name, role: "selector", settings: identitySettings(node) }]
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
