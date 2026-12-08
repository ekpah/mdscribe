import Markdoc from "@markdoc/markdoc";
import type {
	Config,
	Node,
	Schema,
	SchemaAttribute,
	SchemaChild,
	ValidationError,
} from "@markdoc/markdoc";

import type { VariableDomain } from "../parse/validate-markdoc-tag-contracts";

/**
 * An attribute that names a template variable it only reads, e.g. the value a
 * display tag shows. Created with `variable()`.
 */
export interface TagVariableAttribute extends SchemaAttribute {
	variable: { domain: VariableDomain };
}

/** One tag, from which its Markdoc schema, placement rules and model guidance are derived. */
export interface TagDefinition {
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
	/** Guidance line for the model; tags without one are not described to it. */
	prompt?: string;
}

/** A read-only mention of a variable by a tag attribute created with `variable()`. */
export interface TagVariableReference {
	attribute: string;
	domain: VariableDomain;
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
	/** Variables named by `variable()` attributes, in document order. */
	variableReferences: (content: string) => TagVariableReference[];
}

/** Declares a tag; returns the definition unchanged for `createTagCatalog`. */
export const defineTag = <T extends TagDefinition>(definition: T): T => definition;

/**
 * An attribute naming a variable the tag reads, e.g. `value="FEV1"`. It does not
 * declare the variable; the name must not be empty.
 */
export const variable = ({
	description,
	domain,
	required = true,
}: {
	description?: string;
	domain: VariableDomain;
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
	variable: { domain },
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
	definitions: readonly TagDefinition[],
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
						domain: schema.variable.domain,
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
		definitions,
		guidance: definitions.flatMap((definition) => (definition.prompt ? [definition.prompt] : [])),
		tags: Object.fromEntries(
			definitions.map((definition) => [definition.name, toSchema(definition)]),
		),
		variableReferences,
	};
};
