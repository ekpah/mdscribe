import Markdoc from "@markdoc/markdoc";
import type {
	Config,
	Node,
	Schema,
	SchemaAttribute,
	SchemaChild,
	Tag,
	ValidationError,
} from "@markdoc/markdoc";

import type {
	MarkdocContractAttribute,
	VariableContract,
	VariableType,
	VariableRoles,
} from "../parse/validate-markdoc-tag-contracts";

/**
 * An attribute that names a template variable it only reads, e.g. the value a
 * display tag shows. Created with `variable()`.
 */
export interface TagVariableAttribute extends SchemaAttribute {
	variable: { type: VariableType };
}

/** One mention of a shared variable by a tag, from which the variable's contract is built. */
export interface TagVariable {
	/** The variable name as written; a scope such as a list prefixes it. */
	name: string;
	type: VariableType;
	role: keyof VariableRoles;
	/** For an `enum`: the options this mention offers; all mentions together form the variable's options. */
	options?: string[];
	/** Identity settings that must agree across all mentions; unset ones are ignored. */
	settings?: Partial<Record<MarkdocContractAttribute, string | undefined>>;
}

/** A tag node with the scope (the name of the list) it stands in. */
export interface ScopedTagNode {
	node: Node;
	scope?: string;
}

/** What a tag's template-wide `check` sees. */
export interface TagCheckContext {
	/** The whole template, for rules about its structure, such as what stands at the top level. */
	ast: Node;
	/** This tag's nodes in document order. */
	nodes: readonly ScopedTagNode[];
	/** Every tag node of the template in document order, for rules that read other tags. */
	all: readonly ScopedTagNode[];
	/** The template's variable contracts, keyed by scoped name. */
	contracts: ReadonlyMap<string, VariableContract>;
	/** The variables a node names, before scoping; empty for tags without `variables`. */
	variablesOf: (node: Node) => TagVariable[];
}

/** A diagnostic a tag's `check` reports: a code and its own fields. */
export interface TagDiagnostic {
	code: string;
	severity: "error" | "warning";
}

/** A Markdoc schema error, e.g. from a tag's attribute `validate`, as tag `messages` receive it. */
export interface TagSchemaDiagnostic {
	code: "markdoc-schema";
	id: string;
	message: string;
}

/** One tag, from which its Markdoc schema, placement rules and model guidance are derived. */
export interface TagDefinition<D extends TagDiagnostic = TagDiagnostic> {
	/** Markdoc tag name, e.g. `section`. */
	name: string;
	/** One line for docs and the schema's `description`. */
	description: string;
	/** Only inside an aside container (see `TagCatalogOptions.aside`), never in the text. */
	asideOnly?: boolean;
	selfClosing?: boolean;
	/** Markdoc's inline/block placement; unset accepts both. */
	inline?: boolean;
	/**
	 * Tags allowed directly inside this one; unset allows any. A tag listed here
	 * becomes a child-only tag: it may stand only directly inside a tag listing it.
	 */
	children?: string[];
	/** Markdoc node types allowed as children (Markdoc's schema `children`); unset allows any. */
	content?: SchemaChild[];
	attributes?: Record<string, SchemaAttribute | TagVariableAttribute>;
	/** Whole-node rules beyond the attribute schemas, e.g. across children. */
	validate?: Schema["validate"];
	/** Component name; the host supplies the component in its component map. */
	render: string;
	transform?: Schema["transform"];
	/** Guidance line for a model that fills a template; tags without one are not described to it. */
	prompt?: string;
	/** Guidance for a model that writes templates, e.g. syntax and rules with an example. */
	authoring?: string;
	/** The shared variables a node of this tag mentions; they make up the variable contracts. */
	variables?: (node: Node) => TagVariable[];
	/** The scope a node opens for the tags inside it, e.g. a list's name; their variables become `scope.name`. */
	scope?: (node: Node) => string | undefined;
	/** Template-wide rules for this tag's nodes, run with the variable contracts at validation. */
	check?: (context: TagCheckContext) => D[];
	/** German text for one of this tag's diagnostics or schema errors; undefined for others. */
	// Method syntax keeps definitions with their own diagnostic types assignable to `TagDefinition`.
	message?(diagnostic: D | TagSchemaDiagnostic): string | undefined;
	/** Repairs source before rendering, e.g. strips tags that would swallow the text. */
	sanitize?: (content: string) => string;
	/**
	 * A block of this tag reads as one more line of the surrounding paragraphs: the
	 * renderers mark it with `joinPrevious`/`joinNext` from the source layout and
	 * show the blank line between line blocks as an empty line.
	 */
	lineFlow?: boolean;
	/** Rewrites a rendered node of this tag for the portable template layout, unless the host supplies its component. */
	layout?: (tag: Tag) => void;
}

/** The diagnostics a definition's `check` reports. */
export type DiagnosticOf<T> = T extends { check: (context: TagCheckContext) => (infer D)[] }
	? D
	: never;

// A global symbol, so a schema built by one copy of this package (such as the
// published build) is still recognised by another (such as the sources).
const DEFINITION = Symbol.for("markdoc-md.tag-definition");

/** The definition behind a catalog schema, or undefined for a plain Markdoc schema. */
export const definitionOf = (schema: Schema | undefined): TagDefinition | undefined =>
	(schema as { [DEFINITION]?: TagDefinition } | undefined)?.[DEFINITION];

/** The tag definitions behind a config's tags, once each, keyed by tag name. */
export const tagDefinitionsOf = (config: Config): Map<string, TagDefinition> => {
	const definitions = new Map<string, TagDefinition>();
	for (const [name, schema] of Object.entries(config.tags ?? {})) {
		const definition = definitionOf(schema);
		if (definition) {
			definitions.set(name, definition);
		}
	}
	return definitions;
};

/** A read-only mention of a variable by a tag attribute created with `variable()`. */
export interface TagVariableReference {
	attribute: string;
	type: VariableType;
	location?: Node["location"];
	name: string;
	tag: string;
}

export interface TagCatalogOptions {
	/**
	 * Whether a node is an aside container, the only place `asideOnly` tags may
	 * appear. Hosts decide what an aside is, e.g. a section type.
	 */
	aside?: (node: Node) => boolean;
}

export interface TagCatalog {
	readonly definitions: readonly TagDefinition[];
	/**
	 * Markdoc schemas to merge into `Config["tags"]`. Their `validate` functions
	 * enforce `asideOnly` and `children`, so `validateMarkdocTemplate` with the
	 * merged config reports placement errors like any other schema error.
	 */
	readonly tags: NonNullable<Config["tags"]>;
	/** Each definition's `prompt`, in catalog order. */
	readonly guidance: readonly string[];
	/** Each definition's `authoring` guidance, in catalog order. */
	readonly authoring: readonly string[];
	/** The German text a definition gives a diagnostic, or undefined. */
	message: (diagnostic: TagDiagnostic | TagSchemaDiagnostic) => string | undefined;
	/** Variables named by `variable()` attributes, in document order. */
	variableReferences: (content: string) => TagVariableReference[];
}

/** Declares a tag; returns the definition unchanged for `createTagCatalog`. */
// oxlint-disable-next-line typescript/no-explicit-any -- Any diagnostic type; `DiagnosticOf` recovers it.
export const defineTag = <T extends TagDefinition<any>>(definition: T): T => definition;

/**
 * An attribute naming a variable the tag reads, e.g. `value="FEV1"`. It does not
 * declare the variable; the name must not be empty.
 */
export const variable = ({
	description,
	type: valueType,
	required = true,
}: {
	description?: string;
	type: VariableType;
	required?: boolean;
}): TagVariableAttribute => ({
	description,
	required,
	type: String,
	validate(value, _config, name) {
		return typeof value === "string" && !value.trim()
			? [
					{
						id: "variable-name-empty",
						level: "error",
						message: `The '${name}' attribute must name a variable.`,
					},
				]
			: [];
	},
	variable: { type: valueType },
});

const isVariableAttribute = (
	attribute: SchemaAttribute | TagVariableAttribute,
): attribute is TagVariableAttribute => "variable" in attribute;

const isTag = (node: Node): boolean => node.type === "tag" && typeof node.tag === "string";

/** The nearest tags below `node`, not looking into them. */
const childTags = (node: Node): Node[] =>
	node.children.flatMap((child) => (isTag(child) ? [child] : childTags(child)));

const quoteList = (names: Iterable<string>) => [...names].map((name) => `'${name}'`).join(", ");

/**
 * Collects tag definitions into a host's catalog. Templates never bring code:
 * a host registers its definitions here and merges `tags` into its config.
 */
export const createTagCatalog = (
	// oxlint-disable-next-line typescript/no-explicit-any -- Definitions report different diagnostics.
	definitions: readonly TagDefinition<any>[],
	options: TagCatalogOptions = {},
): TagCatalog => {
	const byName = new Map<string, TagDefinition>();
	for (const definition of definitions) {
		if (byName.has(definition.name)) {
			throw new Error(`Tag '${definition.name}' is defined more than once.`);
		}
		byName.set(definition.name, definition);
	}
	const isAside = options.aside ?? (() => false);
	// A child-only tag may stand only directly inside one of the tags listing it.
	const parentsOf = new Map<string, Set<string>>();
	for (const definition of definitions) {
		for (const child of definition.children ?? []) {
			parentsOf.set(child, (parentsOf.get(child) ?? new Set()).add(definition.name));
		}
	}

	/**
	 * Placement rules, run by `Markdoc.validate` for every node of this tag. Markdoc
	 * passes the node's ancestors as `config.validation.parents`, so a tag checks
	 * where it stands; the tags it contains are checked by walking down to them.
	 */
	const placementRules = (definition: TagDefinition, node: Node, config: Config) => {
		const errors: ValidationError[] = [];
		const ancestors = config.validation?.parents ?? [];
		if (definition.asideOnly && !ancestors.some(isAside)) {
			errors.push({
				id: "tag-aside-only",
				level: "error",
				message: `'${definition.name}' belongs in an aside, not in the text of the document.`,
			});
		}
		const parents = parentsOf.get(definition.name);
		const parent = ancestors.findLast(isTag);
		if (parents && !parents.has(parent?.tag ?? "")) {
			errors.push({
				id: "tag-parent-invalid",
				level: "error",
				message: `'${definition.name}' belongs directly inside ${quoteList(parents)}.`,
			});
		}
		const allowed = definition.children;
		if (allowed) {
			for (const child of childTags(node)) {
				if (!allowed.includes(child.tag ?? "")) {
					errors.push({
						id: "tag-child-invalid",
						level: "error",
						location: child.location,
						message: `'${definition.name}' may only contain ${quoteList(allowed)}, not '${child.tag}'.`,
					});
				}
			}
		}
		return errors;
	};

	const toSchema = (definition: TagDefinition): Schema => {
		const schema: Schema = {
			description: definition.description,
			render: definition.render,
			validate(node, config) {
				const own = definition.validate?.(node, config) ?? [];
				const placement = placementRules(definition, node, config);
				// Markdoc allows asynchronous rules; keep them asynchronous.
				return own instanceof Promise
					? own.then((errors) => [...errors, ...placement])
					: [...own, ...placement];
			},
		};
		if (definition.attributes) {
			schema.attributes = definition.attributes;
		}
		if (definition.content) {
			schema.children = definition.content;
		}
		if (definition.inline !== undefined) {
			schema.inline = definition.inline;
		}
		if (definition.selfClosing !== undefined) {
			schema.selfClosing = definition.selfClosing;
		}
		if (definition.transform) {
			schema.transform = definition.transform;
		}
		Object.defineProperty(schema, DEFINITION, { value: definition });
		return schema;
	};

	const variableReferences = (content: string): TagVariableReference[] => {
		const references: TagVariableReference[] = [];
		for (const node of Markdoc.parse(content).walk()) {
			const definition = isTag(node) ? byName.get(node.tag ?? "") : undefined;
			for (const [attribute, schema] of Object.entries(definition?.attributes ?? {})) {
				const name = node.attributes[attribute];
				if (definition && isVariableAttribute(schema) && typeof name === "string" && name.trim()) {
					references.push({
						attribute,
						type: schema.variable.type,
						location: node.location,
						name: name.trim(),
						tag: definition.name,
					});
				}
			}
		}
		return references;
	};

	return {
		authoring: definitions.flatMap((definition) =>
			definition.authoring ? [definition.authoring] : [],
		),
		definitions,
		guidance: definitions.flatMap((definition) => (definition.prompt ? [definition.prompt] : [])),
		message: (diagnostic) => {
			for (const definition of definitions) {
				const text = definition.message?.(diagnostic);
				if (text !== undefined) {
					return text;
				}
			}
			return undefined;
		},
		tags: Object.fromEntries(
			definitions.map((definition) => [definition.name, toSchema(definition)]),
		),
		variableReferences,
	};
};
