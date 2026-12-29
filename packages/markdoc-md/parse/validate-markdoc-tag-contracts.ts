import type { Config, Location, Node } from "@markdoc/markdoc";
import Markdoc from "@markdoc/markdoc";

import { markdocConfig } from "../markdoc-config";
import { tagDefinitionsOf } from "../markdoc-config/define-tag";
import type { ScopedTagNode, TagDefinition, TagVariable } from "../markdoc-config/define-tag";
import type { BuiltinTagDiagnostic } from "../tags/catalog";
import { toScopedName } from "./variables";

export { toScopedName } from "./variables";

/**
 * Tags mention shared variables through their definition's `variables`, such as
 * the `primary` name of `info`, `switch`, `condition`, `calc` and `list` (each
 * member of an array `condition` primary is one variable). A variable has
 * exactly one contract: a value type, identity settings that must agree across
 * all mentions, and the roles the template uses it in. Tags inside a scope, such
 * as a `list`, name fields of its entries; their contracts are keyed `list.field`.
 */
/**
 * The kind of value a variable holds, named as in JSON Schema: `string`, `number`,
 * `boolean`, `date` (JSON Schema's `string` with `format: "date"`), `enum` (one of
 * a switch's options) and `list` (an array of entry objects).
 */
export type VariableType = "boolean" | "date" | "enum" | "list" | "number" | "string";

export interface VariableRoles {
	/** Declared by `calc`: derived from a formula, manual override allowed. */
	computed: boolean;
	/** Declared by `info`: user-editable and rendered verbatim. */
	field: boolean;
	/** Declared by `switch` or `condition`: drives case selection. */
	selector: boolean;
}

export interface VariableContract {
	description?: string;
	type: VariableType;
	formula?: string;
	/** Short display name of `info`/`calc`/`switch` for display tags and input titles. */
	label?: string;
	/** Canonical shared calc rounding policy; omitted calc round means 2. */
	round?: string;
	location?: Location;
	name: string;
	/**
	 * For an `enum`: every option of all its mentions, in order of first
	 * appearance, as JSON Schema's `enum`.
	 */
	options?: string[];
	roles: VariableRoles;
	source?: string;
	unit?: string;
}

/** Identity settings that must agree across all mentions of a variable. */
export type MarkdocContractAttribute =
	| "description"
	| "formula"
	| "label"
	| "round"
	| "source"
	| "unit";

export interface MarkdocSettingConflict {
	attribute: MarkdocContractAttribute;
	conflictingValue: string;
	firstLocation?: Location;
	firstValue: string;
}

/** Diagnostics of the variable contracts themselves; tags add their own through `check`. */
export type VariableContractDiagnostic =
	| {
			code: "variable-type-conflict";
			conflictingType: VariableType;
			conflictingLocation?: Location;
			firstType: VariableType;
			firstLocation?: Location;
			name: string;
			severity: "error";
	  }
	| {
			code: "variable-settings-conflict";
			conflictingLocation?: Location;
			conflicts: MarkdocSettingConflict[];
			name: string;
			severity: "error";
	  };

/** Every diagnostic of the variable contracts and of the built-in tags' checks. */
export type MarkdocTagDiagnostic = VariableContractDiagnostic | BuiltinTagDiagnostic;

const isTagNode = (node: Node): boolean => node.type === "tag" && typeof node.tag === "string";

/**
 * Every tag node in document order with the scope it stands in. A tag's
 * `scope` opens one for the tags inside it; scopes do not nest, so an inner one
 * keeps the outer scope and the tag that opens it reports the nesting.
 */
const scopedTagNodes = (
	ast: Node,
	definitions: ReadonlyMap<string, TagDefinition>,
): ScopedTagNode[] => {
	const nodes: ScopedTagNode[] = [];
	const walk = (node: Node, scope: string | undefined): void => {
		for (const child of node.children) {
			let inner = scope;
			if (isTagNode(child)) {
				nodes.push({ node: child, scope });
				inner = scope ?? definitions.get(child.tag ?? "")?.scope?.(child);
			}
			walk(child, inner);
		}
	};
	walk(ast, undefined);
	return nodes;
};

interface VariableOccurrence {
	type: VariableType;
	location?: Location;
	options?: string[];
	role: keyof VariableRoles;
	settings: Partial<Record<MarkdocContractAttribute, string | undefined>>;
}

/** The variables a node names, before scoping, from its tag's `variables`. */
const variablesOf = (definitions: ReadonlyMap<string, TagDefinition>, node: Node): TagVariable[] =>
	(definitions.get(node.tag ?? "")?.variables?.(node) ?? []).filter(({ name }) => name !== "");

interface CanonicalVariable {
	contract: VariableContract;
	settingLocations: Partial<Record<MarkdocContractAttribute, Location | undefined>>;
}

export interface VariableContractsResult {
	contracts: Map<string, VariableContract>;
	diagnostics: VariableContractDiagnostic[];
}

const mergeOccurrence = (
	canonical: CanonicalVariable,
	occurrence: VariableOccurrence,
	diagnostics: VariableContractDiagnostic[],
): void => {
	const { contract } = canonical;
	if (occurrence.type !== contract.type) {
		diagnostics.push({
			code: "variable-type-conflict",
			conflictingType: occurrence.type,
			conflictingLocation: occurrence.location,
			firstType: contract.type,
			firstLocation: contract.location,
			name: contract.name,
			severity: "error",
		});
		return;
	}

	const conflicts: MarkdocSettingConflict[] = [];
	for (const [attribute, value] of Object.entries(occurrence.settings) as [
		MarkdocContractAttribute,
		string | undefined,
	][]) {
		if (value === undefined) {
			continue;
		}
		const existing = contract[attribute];
		if (existing === undefined) {
			contract[attribute] = value;
			canonical.settingLocations[attribute] = occurrence.location;
			continue;
		}
		if (existing !== value) {
			conflicts.push({
				attribute,
				conflictingValue: value,
				firstLocation: canonical.settingLocations[attribute],
				firstValue: existing,
			});
		}
	}
	if (conflicts.length > 0) {
		diagnostics.push({
			code: "variable-settings-conflict",
			conflictingLocation: occurrence.location,
			conflicts,
			name: contract.name,
			severity: "error",
		});
	}
	for (const option of occurrence.options ?? []) {
		contract.options ??= [];
		if (!contract.options.includes(option)) {
			contract.options.push(option);
		}
	}
	contract.roles[occurrence.role] = true;
};

/**
 * Builds the unified variable-contract registry for a parsed template. Every
 * named mention contributes to one contract per variable name. Tolerant:
 * never throws for malformed templates.
 */
export const buildVariableContracts = (
	ast: Node,
	config: Config = markdocConfig,
): VariableContractsResult =>
	buildContracts(scopedTagNodes(ast, tagDefinitionsOf(config)), tagDefinitionsOf(config));

const buildContracts = (
	nodes: readonly ScopedTagNode[],
	definitions: ReadonlyMap<string, TagDefinition>,
): VariableContractsResult => {
	const canonicals = new Map<string, CanonicalVariable>();
	const diagnostics: VariableContractDiagnostic[] = [];

	for (const { node, scope } of nodes) {
		for (const variable of variablesOf(definitions, node)) {
			const name = toScopedName(scope, variable.name);
			const occurrence: VariableOccurrence = {
				type: variable.type,
				location: node.location,
				options: variable.options,
				role: variable.role,
				settings: variable.settings ?? {},
			};
			const canonical = canonicals.get(name) ?? {
				contract: {
					type: occurrence.type,
					location: occurrence.location,
					name,
					roles: { computed: false, field: false, selector: false },
				},
				settingLocations: {},
			};
			mergeOccurrence(canonical, occurrence, diagnostics);
			canonicals.set(name, canonical);
		}
	}

	const contracts = new Map<string, VariableContract>();
	for (const [name, canonical] of canonicals) {
		contracts.set(name, canonical.contract);
	}
	return { contracts, diagnostics };
};

/**
 * The variable contracts' diagnostics followed by every tag's `check`, in the
 * order of the config's tags.
 */
export const validateMarkdocTagContractsInAst = (
	ast: Node,
	config: Config = markdocConfig,
): MarkdocTagDiagnostic[] => {
	const definitions = tagDefinitionsOf(config);
	const all = scopedTagNodes(ast, definitions);
	const { contracts, diagnostics } = buildContracts(all, definitions);
	const result: MarkdocTagDiagnostic[] = [...diagnostics];
	for (const [name, definition] of definitions) {
		if (!definition.check) {
			continue;
		}
		const checked = definition.check({
			all,
			ast,
			contracts,
			nodes: all.filter(({ node }) => node.tag === name),
			variablesOf: (node) => variablesOf(definitions, node),
		});
		result.push(...(checked as MarkdocTagDiagnostic[]));
	}
	return result;
};

export const validateMarkdocTagContracts = (
	content: string,
	config: Config = markdocConfig,
): MarkdocTagDiagnostic[] => validateMarkdocTagContractsInAst(Markdoc.parse(content), config);
