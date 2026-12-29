import Formula from "fparser";

import { toFormulaValue } from "./boolean-coercion";

interface ParsedFormula {
	formula: Formula;
	variables: string[];
}

// Every input change re-evaluates all formulas of a template, and parsing
// costs 10 to 50 times as much as evaluating. A parsed fparser Formula keeps
// no state between evaluations, so one instance serves every caller. The limit
// must exceed the formulas of the largest template, or each recalculation
// evicts what it needs next; a parsed formula takes about 2.6 KB.
const MAX_PARSED_FORMULAS = 10_000;
const parsedFormulas = new Map<string, ParsedFormula>();

/** Parses a formula once per distinct string. Throws for malformed formulas, which are not cached. */
const parseFormula = (source: string): ParsedFormula => {
	let parsed = parsedFormulas.get(source);
	if (!parsed) {
		const formula = new Formula(source);
		parsed = {
			formula,
			// fparser reports its constants (PI, E, …) as variables; they are not inputs.
			variables: formula
				.getVariables()
				.filter((name) => !Object.hasOwn(Formula.MATH_CONSTANTS, name)),
		};
		if (parsedFormulas.size >= MAX_PARSED_FORMULAS) {
			// Drop the oldest entry, such as an intermediate formula typed in the editor.
			parsedFormulas.delete(parsedFormulas.keys().next().value as string);
		}
		parsedFormulas.set(source, parsed);
	}
	return parsed;
};

/**
 * Parses a calculation formula and returns its referenced input names.
 *
 * `fparser` throws for malformed expressions. Keeping that behavior in this
 * small helper lets validation report the error while renderers can recover.
 */
export const getFormulaVariables = (formula: string): string[] => [
	...parseFormula(formula).variables,
];

/**
 * Evaluates a formula against a variable map, coercing booleans and
 * boolean-like strings to 1/0. Returns `undefined` when the formula cannot be
 * evaluated (malformed formula, an input that is not filled in, or a
 * non-finite result) so render paths stay tolerant.
 */
export const evaluateFormula = (
	formula: string,
	variables: Record<string, unknown>,
): number | string | undefined => {
	try {
		const parsed = parseFormula(formula);
		for (const name of parsed.variables) {
			const value = variables[name];
			if (value === undefined || value === null || value === "") {
				return undefined;
			}
		}
		const values = Object.fromEntries(
			Object.entries(variables).map(([key, value]) => [key, toFormulaValue(value)]),
		) as Record<string, number | string>;
		const result = parsed.formula.evaluate(values);
		return typeof result === "number" && !Number.isFinite(result) ? undefined : result;
	} catch {
		return undefined;
	}
};

export const isValidFormula = (formula: string): boolean => {
	try {
		getFormulaVariables(formula);
		return true;
	} catch {
		return false;
	}
};

const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * Renames a variable in a formula, both as `[name]` and as a bare name; a new
 * name that is not a simple identifier is written in brackets. Only bracketed
 * references are rewritten when a bare rename would affect another variable.
 */
export const renameFormulaVariable = (formula: string, from: string, to: string): string => {
	if (!from || from === to) {
		return formula;
	}
	let variables: string[];
	try {
		variables = getFormulaVariables(formula);
	} catch {
		variables = [];
	}
	const replacement = `[${to}]`;
	const bracketed = formula.replace(new RegExp(`\\[${escapeRegExp(from)}\\]`, "gu"), replacement);
	if (!variables.includes(from)) {
		return bracketed;
	}
	const renamed = bracketed.replace(
		new RegExp(`(?<![\\p{L}\\p{N}_.\\[])${escapeRegExp(from)}(?![\\p{L}\\p{N}_.(\\]])`, "gu"),
		SIMPLE_NAME.test(to) ? to : replacement,
	);
	try {
		const expected = new Set(variables.map((name) => (name === from ? to : name)));
		const actual = new Set(getFormulaVariables(renamed));
		// A bare name may also have matched elsewhere; then only brackets are safe.
		return actual.size === expected.size && [...actual].every((name) => expected.has(name))
			? renamed
			: bracketed;
	} catch {
		// The new name is not valid in formulas; keep the reference so validation reports it.
		return renamed;
	}
};
