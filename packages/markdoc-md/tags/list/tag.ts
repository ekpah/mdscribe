import { Tag } from "@markdoc/markdoc";
import type { Config, Location, Node } from "@markdoc/markdoc";

import { defineTag } from "../../markdoc-config/define-tag";
import type { TagVariable } from "../../markdoc-config/define-tag";
import { toOptionalString } from "../../parse/variables";
import { checkSources } from "../../sources/check-sources";
import type { SourceInvalidDiagnostic } from "../../sources/check-sources";

export type ListDiagnostic =
	| SourceInvalidDiagnostic
	| {
			code: "list-nested";
			list: string;
			location?: Location;
			severity: "error";
	  }
	| {
			code: "list-field-shadows-variable";
			list: string;
			location?: Location;
			severity: "error";
			variable: string;
	  };

/**
 * Repeats its content once per entry of a list variable. Tags inside read and
 * write the entry's fields; nested lists are invalid.
 */
export default defineTag({
	attributes: {
		description: { required: false, type: String },
		// Text between two entries, written as is; nothing follows the last one.
		join: { required: false, type: String },
		// Name of one entry, e.g. "Polyp"; used by editors, not by the text.
		label: { required: false, type: String },
		primary: { required: true, type: String },
		source: { required: false, type: String },
	},
	check: ({ all, contracts, nodes, variablesOf }) => {
		const diagnostics: ListDiagnostic[] = checkSources(nodes);
		for (const { node, scope } of nodes) {
			if (scope) {
				diagnostics.push({
					code: "list-nested",
					list: scope,
					location: node.location,
					severity: "error",
				});
			}
		}
		// An entry field must not hide a variable of the same name outside the list.
		for (const { node, scope } of all) {
			for (const { name } of scope ? variablesOf(node) : []) {
				if (scope && contracts.has(name)) {
					diagnostics.push({
						code: "list-field-shadows-variable",
						list: scope,
						location: node.location,
						severity: "error",
						variable: name,
					});
				}
			}
		}
		return diagnostics;
	},
	description: "Repeats its content once per entry of a list.",
	message: (diagnostic: ListDiagnostic | { code: "markdoc-schema" }) => {
		switch (diagnostic.code) {
			case "list-nested": {
				return `Liste „${diagnostic.list}“ enthält eine weitere Liste; Listen lassen sich nicht verschachteln.`;
			}
			case "list-field-shadows-variable": {
				return `Feld „${diagnostic.variable}“ in Liste „${diagnostic.list}“ heißt wie ein Feld außerhalb der Liste; bitte umbenennen.`;
			}
		}
	},
	name: "list",
	prompt:
		"{% list ... %}...{% /list %}: Inhalt einmal pro Eintrag der Liste ausgeben, im Format des Inhalts; Felder darin beziehen sich auf den jeweiligen Eintrag. Ohne Einträge: nichts ausgeben.",
	render: "List",
	scope: (node) => toOptionalString(node.attributes.primary),
	selfClosing: false,
	// Renderers frame a list inside a sentence differently from one around blocks.
	transform(node: Node, config: Config) {
		return new Tag(
			"List",
			{ ...node.transformAttributes(config), ...(node.inline ? { inline: true } : {}) },
			node.transformChildren(config),
		);
	},
	variables: (node): TagVariable[] => {
		const name = toOptionalString(node.attributes.primary);
		return name
			? [
					{
						type: "list",
						name,
						role: "field",
						settings: {
							description: toOptionalString(node.attributes.description),
							source: toOptionalString(node.attributes.source),
						},
					},
				]
			: [];
	},
});
