import type { Location, Node } from "@markdoc/markdoc";

import { roundAttribute } from "../../markdoc-config/attributes";
import { immediateChildTags } from "../../markdoc-config/child-tags";
import { defineTag } from "../../markdoc-config/define-tag";
import type { ScopedTagNode, TagCheckContext, TagVariable } from "../../markdoc-config/define-tag";
import { getFormulaVariables, isValidFormula } from "../../parse/formula";
import type { VariableContract } from "../../parse/validate-markdoc-tag-contracts";
import { toOptionalString, toScopedName } from "../../parse/variables";

export type CalcDiagnostic =
	| {
			calc: string;
			code: "calc-variable-not-numeric";
			domain: "date" | "list" | "text";
			location?: Location;
			severity: "error";
			variable: string;
	  }
	| {
			caseKeys: string[];
			code: "calc-case-values-missing";
			location?: Location;
			calc: string;
			severity: "error";
			switch: string;
	  }
	| {
			calc: string;
			code: "calc-cycle";
			location?: Location;
			severity: "error";
	  };

const isCalc = (node: Node): boolean => node.tag === "calc" || node.tag === "score";

/** A formula reference inside a list names the entry's field if it has one, else a global. */
const resolveScopedName = (
	contracts: ReadonlyMap<string, VariableContract>,
	scope: string | undefined,
	name: string,
): string => {
	const scoped = toScopedName(scope, name);
	return contracts.has(scoped) ? scoped : name;
};

/**
 * A formula needs numbers: a text or date field it uses (an info without
 * `type="number"`) would silently count as 0, and every option of an enum
 * switch it uses needs a numeric value somewhere.
 */
const checkCalcVariables = (
	{ node, scope }: ScopedTagNode,
	contracts: ReadonlyMap<string, VariableContract>,
	switches: Map<string, Node[]>,
): CalcDiagnostic[] => {
	const formula = toOptionalString(node.attributes.formula);
	let formulaVariables: string[] = [];
	try {
		formulaVariables = formula ? getFormulaVariables(formula) : [];
	} catch {
		return [];
	}

	const calc = toOptionalString(node.attributes.primary) ?? formula ?? "";
	const diagnostics: CalcDiagnostic[] = [];
	for (const variable of formulaVariables) {
		const key = resolveScopedName(contracts, scope, variable);
		const contract = contracts.get(key);
		if (contract?.domain === "text" || contract?.domain === "date" || contract?.domain === "list") {
			diagnostics.push({
				calc,
				code: "calc-variable-not-numeric",
				domain: contract.domain,
				location: contract.location,
				severity: "error",
				variable,
			});
			continue;
		}
		if (contract?.domain !== "enum") {
			continue;
		}
		const occurrences = switches.get(key) ?? [];
		const mapped = new Map<string, boolean>();
		for (const caseNode of occurrences.flatMap((occurrence) =>
			immediateChildTags(occurrence, "case"),
		)) {
			const option = toOptionalString(caseNode.attributes.primary);
			if (option) {
				mapped.set(option, mapped.get(option) || typeof caseNode.attributes.value === "number");
			}
		}
		const caseKeys = [...mapped].filter(([, hasValue]) => !hasValue).map(([option]) => option);
		if (caseKeys.length > 0) {
			diagnostics.push({
				caseKeys,
				calc,
				code: "calc-case-values-missing",
				location: occurrences[0]?.location,
				severity: "error",
				switch: variable,
			});
		}
	}
	return diagnostics;
};

/** Named calculations that depend on themselves, directly or through other calcs. */
const checkCalcCycles = (
	calcs: readonly ScopedTagNode[],
	contracts: ReadonlyMap<string, VariableContract>,
): CalcDiagnostic[] => {
	const dependencies = new Map<string, { location?: Location; names: string[] }>();
	for (const { scope, node } of calcs) {
		const primary = toOptionalString(node.attributes.primary);
		const name = primary && toScopedName(scope, primary);
		if (!name || dependencies.has(name)) {
			continue;
		}
		let names: string[] = [];
		try {
			names = getFormulaVariables(toOptionalString(node.attributes.formula) ?? "").map((variable) =>
				resolveScopedName(contracts, scope, variable),
			);
		} catch {
			/* Malformed formulas are reported by the calc schema. */
		}
		dependencies.set(name, { location: node.location, names });
	}
	const cyclic = new Set<string>();
	const finished = new Set<string>();
	const path: string[] = [];
	const visit = (name: string) => {
		if (finished.has(name) || !dependencies.has(name)) {
			return;
		}
		const start = path.indexOf(name);
		if (start >= 0) {
			for (const member of path.slice(start)) {
				cyclic.add(member);
			}
			return;
		}
		path.push(name);
		for (const dependency of dependencies.get(name)?.names ?? []) {
			visit(dependency);
		}
		path.pop();
		finished.add(name);
	};
	for (const name of dependencies.keys()) {
		visit(name);
	}
	return [...cyclic].map((calc) => ({
		calc,
		code: "calc-cycle",
		location: dependencies.get(calc)?.location,
		severity: "error",
	}));
};

/** `calc` and its legacy spelling `score` share their nodes, so only `calc` checks. */
const checkCalcs = ({ all, contracts }: TagCheckContext): CalcDiagnostic[] => {
	const calcs = all.filter(({ node }) => isCalc(node));
	// Formulas may read switch values, whose options need numbers.
	const switches = new Map<string, Node[]>();
	for (const { node, scope } of all) {
		const primary = node.tag === "switch" ? toOptionalString(node.attributes.primary) : undefined;
		if (primary) {
			const name = toScopedName(scope, primary);
			switches.set(name, [...(switches.get(name) ?? []), node]);
		}
	}
	return [
		...calcs.flatMap((calc) => checkCalcVariables(calc, contracts, switches)),
		...checkCalcCycles(calcs, contracts),
	];
};

const calc = defineTag({
	attributes: {
		description: { required: false, type: String },
		// Short name for display tags (rows, legends, compared values) and the input title.
		label: { required: false, type: String },
		formula: {
			required: true,
			type: String,
			validate(value) {
				if (typeof value !== "string" || isValidFormula(value)) {
					return [];
				}
				return [
					{
						id: "calc-formula-invalid",
						level: "error",
						message: "The 'formula' attribute must be a valid calc formula.",
					},
				];
			},
		},
		primary: {
			required: true,
			type: String,
			validate(value) {
				return typeof value === "string" && !value.trim()
					? [
							{
								id: "calc-primary-invalid",
								level: "error",
								message: "Calc requires a non-empty primary name.",
							},
						]
					: [];
			},
		},
		renderUnit: {
			default: false,
			type: Boolean,
		},
		round: roundAttribute,
		source: { required: false, type: String },
		unit: { type: String },
	},
	authoring:
		'{% calc "risk" formula="[age] + [smoker]" unit="points" /%} calculates a value; bracketed names refer to other values. A non-empty name and a formula are required. Child declarations are optional (undeclared references become number inputs); include a switch child when the formula uses a categorical value. Every info a formula uses needs type="number"; a text or date info in a formula is an error. label is an optional short name as on info. round sets decimal places (default 2, false disables rounding) and the rounded result is what other calcs and conditions use.\n- Every named calc is computed even in hidden or unselected sections, once all values its formula uses are filled in; until then it shows "…" and conditions on it use their default case. Repeated calcs with the same name must have the same formula and round.',
	check: checkCalcs,
	content: ["tag", "text"],
	description: "Calculates a value from a formula over other values.",
	message: (diagnostic: CalcDiagnostic | { code: "markdoc-schema"; id: string }) => {
		if (diagnostic.code === "markdoc-schema") {
			return {
				"calc-formula-invalid":
					"Die Formel eines Calc-Tags ist ungültig. Prüfen Sie Klammern und Operatoren.",
				"calc-primary-invalid": "Ein Calc-Tag braucht einen Namen.",
			}[diagnostic.id];
		}
		switch (diagnostic.code) {
			case "calc-variable-not-numeric": {
				const field = { date: "ein Datumsfeld", list: "eine Liste", text: "ein Textfeld" }[
					diagnostic.domain
				];
				return `„${diagnostic.variable}“ wird in der Formel von Calc „${diagnostic.calc}“ verwendet, ist aber ${field} – bitte type="number" ergänzen.`;
			}
			case "calc-case-values-missing": {
				return `Switch „${diagnostic.switch}“ im Calc „${diagnostic.calc}“ benötigt numerische Werte für: ${diagnostic.caseKeys.join(", ")}.`;
			}
			case "calc-cycle": {
				return `Calc „${diagnostic.calc}“ hängt von sich selbst ab.`;
			}
		}
	},
	name: "calc",
	prompt:
		"{% calc ... /%} oder {% calc ... %}...{% /calc %}: Formel mit belegten Angaben berechnen ([Name] ist der Wert des gleichnamigen Felds, bei einer Auswahl der value= der gewählten Option, Checkbox 1/0) und wie angegeben runden (round, Standard 2 Stellen); enthaltene Tags sind nur Berechnungskomponenten; falls nicht sicher berechenbar: [nicht berechenbar].",
	render: "Calc",
	variables: (node): TagVariable[] => {
		const name = toOptionalString(node.attributes.primary);
		return name
			? [
					{
						domain: "number",
						name,
						role: "computed",
						settings: {
							formula: toOptionalString(node.attributes.formula),
							label: toOptionalString(node.attributes.label),
							round: String(node.attributes.round ?? 2),
							unit: toOptionalString(node.attributes.unit),
						},
					},
				]
			: [];
	},
});

/** Legacy spelling of `calc`; both transform to the Calc component. */
const score = defineTag({
	...calc,
	authoring: undefined,
	check: undefined,
	name: "score",
	prompt: undefined,
});

/** `calc` and its legacy alias `score`. */
export default [calc, score];
