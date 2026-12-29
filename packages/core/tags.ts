import { Tag } from "@markdoc/markdoc";
import type { Config, Node } from "@markdoc/markdoc";
import { defineTag } from "markdoc-md/config";

/**
 * The tags Core gives a meaning: `fill` writes a text for every `ai`. A host lists them in its
 * template language. No server dependencies, so hosts use them in the browser too.
 */

/** An instruction for the AI, inline or around whole paragraphs; never part of the text. */
export const ai = defineTag({
	content: [
		"blockquote",
		"em",
		"heading",
		"inline",
		"item",
		"list",
		"paragraph",
		"softbreak",
		"hardbreak",
		"strong",
		"tag",
		"text",
	],
	description: "An instruction for the AI, inline or around paragraphs; never part of the text.",
	name: "ai",
	prompt: "{% ai %}...{% /ai %}: Anweisung zum Formulieren; befolgen, aber nie selbst ausgeben.",
	render: "Ai",
	selfClosing: false,
	transform(node: Node, config: Config) {
		return new Tag("Ai", node.inline ? {} : { block: true }, node.transformChildren(config));
	},
});
