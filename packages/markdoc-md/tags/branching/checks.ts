import type { Location, Node } from "@markdoc/markdoc";

import { immediateChildTags } from "../../markdoc-config/child-tags";
import type { ScopedTagNode, TagSchemaDiagnostic } from "../../markdoc-config/define-tag";
import type { CaseCondition } from "../../parse/case-conditions";
import {
	CASE_CONDITION_OPERATORS,
	parseConditionCase,
	toConditionMembers,
} from "../../parse/case-conditions";
import { toOptionalString, toScopedName } from "../../parse/variables";

export type CaseConditionIssue =
	| "invalid-literal"
	| "duplicate-predicate"
	| "invalid-members"
	| "group-source-unsupported"
	| "invalid-case-value"
	| "condition-case-value"
	| "conflicting-operators"
	| "empty-range"
	| "missing-condition"
	| "primary-and-condition"
	| "comparison-in-switch"
	| "missing-option"
	| "number-switch-unsupported"
	| "array-switch-unsupported";

export type BranchingDiagnostic =
	| {
			code: "case-condition-invalid";
			location?: Location;
			reason: CaseConditionIssue;
			severity: "error";
			switch: string;
	  }
	| {
			code: "case-unreachable";
			location?: Location;
			severity: "error";
			switch: string;
	  }
	| {
			caseKey?: string;
			code: "orphan-case";
			location?: Location;
			severity: "error";
	  }
	| {
			caseKey: string;
			code: "case-value-conflict";
			conflictingLocation?: Location;
			conflictingValue: number;
			firstLocation?: Location;
			firstValue: number;
			severity: "error";
			switch: string;
	  };

/** The cases a switch or condition owns. */
export const immediateCases = (node: Node): Node[] => immediateChildTags(node, "case");

/** Issues of one member's comparisons that parsing alone does not detect. */
const validateCaseCondition = (condition: CaseCondition): CaseConditionIssue | null => {
	const hasLower = condition.gt !== undefined || condition.gte !== undefined;
	const hasUpper = condition.lt !== undefined || condition.lte !== undefined;
	if (
		(condition.eq !== undefined && (hasLower || hasUpper)) ||
		(condition.gt !== undefined && condition.gte !== undefined) ||
		(condition.lt !== undefined && condition.lte !== undefined)
	) {
		return "conflicting-operators";
	}
	const lower = condition.gt ?? condition.gte;
	const upper = condition.lt ?? condition.lte;
	if (lower !== undefined && upper !== undefined) {
		const inclusiveBoth = condition.gte !== undefined && condition.lte !== undefined;
		if (inclusiveBoth ? upper < lower : upper <= lower) {
			return "empty-range";
		}
	}
	return null;
};

type CaseIssueReporter = (reason: CaseConditionIssue, target?: Node) => void;

const caseIssueReporter =
	(node: Node, name: string, diagnostics: BranchingDiagnostic[]): CaseIssueReporter =>
	(reason, target = node) =>
		diagnostics.push({
			code: "case-condition-invalid",
			location: target.location,
			reason,
			severity: "error",
			switch: name,
		});

const reportUnreachableCases = (
	node: Node,
	name: string,
	diagnostics: BranchingDiagnostic[],
): void => {
	let seenDefault = false;
	for (const caseNode of immediateCases(node)) {
		if (seenDefault) {
			diagnostics.push({
				code: "case-unreachable",
				location: caseNode.location,
				severity: "error",
				switch: name,
			});
		}
		seenDefault ||= caseNode.attributes.default === true;
	}
};

/** Numeric `condition` cases: well-formed, satisfiable, and distinct comparisons. */
export const checkConditions = (nodes: readonly ScopedTagNode[]): BranchingDiagnostic[] => {
	const diagnostics: BranchingDiagnostic[] = [];
	for (const { node } of nodes) {
		const { primary } = node.attributes;
		const name = Array.isArray(primary) ? primary.join(", ") : String(primary ?? "");
		const report = caseIssueReporter(node, name, diagnostics);
		if (!toConditionMembers(primary)) {
			report("invalid-members");
		}
		if (Array.isArray(primary) && node.attributes.source !== undefined) {
			report("group-source-unsupported");
		}
		reportUnreachableCases(node, name, diagnostics);
		const predicates = new Set<string>();
		for (const caseNode of immediateCases(node)) {
			if (caseNode.attributes.primary !== undefined) {
				report("primary-and-condition", caseNode);
			}
			if (caseNode.attributes.value !== undefined) {
				report("condition-case-value", caseNode);
			}
			const condition = parseConditionCase(caseNode.attributes, primary);
			if (typeof condition === "string") {
				report(condition, caseNode);
				continue;
			}
			for (const member of condition.members) {
				const issue = member && validateCaseCondition(member);
				if (issue) {
					report(issue, caseNode);
				}
			}
			const predicate = JSON.stringify(condition);
			if (predicates.has(predicate)) {
				report("duplicate-predicate", caseNode);
			}
			predicates.add(predicate);
		}
	}
	return diagnostics;
};

/** Categorical `switch` cases: distinct option keys with consistent global numeric values. */
export const checkSwitches = (nodes: readonly ScopedTagNode[]): BranchingDiagnostic[] => {
	const diagnostics: BranchingDiagnostic[] = [];
	// A numeric mapping is shared by every switch with this primary.
	const caseValues = new Map<string, { location?: Location; value: number }>();
	for (const { node, scope } of nodes) {
		const { primary } = node.attributes;
		const name = Array.isArray(primary) ? primary.join(", ") : String(primary ?? "");
		const report = caseIssueReporter(node, name, diagnostics);
		if (Array.isArray(primary)) {
			report("array-switch-unsupported");
		}
		if (node.attributes.type === "number") {
			report("number-switch-unsupported");
		}
		// A switch default is a fallback wherever it stands, so later keyed cases stay reachable.

		const keys = new Set<string>();
		for (const caseNode of immediateCases(node)) {
			const isDefault = caseNode.attributes.default === true;
			const caseKey = toOptionalString(caseNode.attributes.primary);
			const { value } = caseNode.attributes;
			const hasComparison = CASE_CONDITION_OPERATORS.some(
				(operator) => caseNode.attributes[operator] !== undefined,
			);
			if (hasComparison) {
				report(isDefault ? "conflicting-operators" : "comparison-in-switch", caseNode);
			}
			if (isDefault && caseKey) {
				report("primary-and-condition", caseNode);
			}
			if (
				value !== undefined &&
				(isDefault || typeof value !== "number" || !Number.isFinite(value))
			) {
				report("invalid-case-value", caseNode);
			}
			if (!caseKey) {
				// Only the rendering fallback has no option key.
				if (!isDefault && !hasComparison) {
					report("missing-option", caseNode);
				}
				continue;
			}
			if (keys.has(caseKey)) {
				report("duplicate-predicate", caseNode);
			}
			keys.add(caseKey);

			if (typeof primary !== "string" || typeof value !== "number") {
				continue;
			}
			const contractKey = `${toScopedName(scope, primary)}\u0000${caseKey}`;
			const first = caseValues.get(contractKey);
			if (!first) {
				caseValues.set(contractKey, { location: caseNode.location, value });
			} else if (first.value !== value) {
				diagnostics.push({
					caseKey,
					code: "case-value-conflict",
					conflictingLocation: caseNode.location,
					conflictingValue: value,
					firstLocation: first.location,
					firstValue: first.value,
					severity: "error",
					switch: primary,
				});
			}
		}
	}
	return diagnostics;
};

/** Cases outside a switch or condition. */
export const checkOrphanCases = (
	cases: readonly ScopedTagNode[],
	all: readonly ScopedTagNode[],
): BranchingDiagnostic[] => {
	const attached = new Set(
		all.flatMap(({ node }) =>
			node.tag === "switch" || node.tag === "condition" ? immediateCases(node) : [],
		),
	);
	return cases
		.filter(({ node }) => !attached.has(node))
		.map(({ node }) => ({
			caseKey: toOptionalString(node.attributes.primary),
			code: "orphan-case" as const,
			location: node.location,
			severity: "error" as const,
		}));
};

/** German text of a branching diagnostic; undefined for other diagnostics. */
export const branchingMessage = (
	diagnostic: BranchingDiagnostic | TagSchemaDiagnostic,
): string | undefined => {
	switch (diagnostic.code) {
		case "case-condition-invalid": {
			const reasons = {
				"array-switch-unsupported": "mehrere Feldnamen; bitte condition statt switch verwenden",
				"comparison-in-switch":
					"numerische Vergleiche; dafür bitte condition statt switch verwenden",
				"condition-case-value":
					"einen Fall mit value; Conditions wählen nur Inhalte aus und vergeben keine Werte",
				"conflicting-operators": "widersprüchliche Bedingungsoperatoren",
				"duplicate-predicate": "eine mehrfach verwendete Fallbedingung",
				"empty-range": "einen leeren Wertebereich",
				"group-source-unsupported":
					"eine Gruppen-Quelle; Quellen müssen einzelnen Feldern zugeordnet werden",
				"invalid-case-value": "ungültige oder nicht passend zugeordnete numerische Fallwerte",
				"invalid-literal": "ungültige Vergleichswerte oder eine falsche Anzahl von Werten",
				"invalid-members": "leere oder doppelte Feldnamen",
				"missing-condition":
					"eine fehlende Bedingung (condition benötigt eq/gt/gte/lt/lte oder default=true)",
				"missing-option": "einen Fall ohne Optionsnamen",
				"number-switch-unsupported": "type=number; bitte condition ohne type verwenden",
				"primary-and-condition": "sowohl einen Options-Namen als auch eine Bedingung",
			} as const;
			return `Tag „${diagnostic.switch}“ enthält ${reasons[diagnostic.reason]}.`;
		}
		case "case-unreachable": {
			return `Tag „${diagnostic.switch}“ enthält nach dem Standardfall einen unerreichbaren Fall.`;
		}
		case "orphan-case": {
			return diagnostic.caseKey
				? `Case „${diagnostic.caseKey}“ steht außerhalb eines Switch- oder Condition-Tags.`
				: "Ein Case steht außerhalb eines Switch- oder Condition-Tags.";
		}
		case "case-value-conflict": {
			return `Switch „${diagnostic.switch}“ verwendet für Option „${diagnostic.caseKey}“ widersprüchliche numerische Werte.`;
		}
	}
};
