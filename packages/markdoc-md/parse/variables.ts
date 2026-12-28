import type { Node } from "@markdoc/markdoc";

/** A non-empty string attribute, or undefined. */
export const toOptionalString = (value: unknown): string | undefined =>
	typeof value === "string" && value.length > 0 ? value : undefined;

/** `description`, `source` and `unit` of a node, the identity settings most tags share. */
export const identitySettings = (node: Node) => ({
	description: toOptionalString(node.attributes.description),
	source: toOptionalString(node.attributes.source),
	unit: toOptionalString(node.attributes.unit),
});

/** The contract key of a field inside the scope (list) named `scope`, or the global name. */
export const toScopedName = (scope: string | undefined, name: string): string =>
	scope ? `${scope}.${name}` : name;
