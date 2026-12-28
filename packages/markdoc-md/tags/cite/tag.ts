import type { Location } from "@markdoc/markdoc";

import { readCiteCitations } from "../../citations/cite-attributes";
import { MAX_CITATION_QUOTE_LENGTH } from "../../citations/resolvers/types";
import { defineTag } from "../../markdoc-config/define-tag";
import { sanitizeCiteTags } from "./sanitize";

export type CiteDiagnostic =
	| {
			code: "citation-source-invalid";
			location?: Location;
			message: string;
			severity: "error";
			source: string;
	  }
	| {
			code: "citation-malformed";
			location?: Location;
			message: string;
			severity: "error";
	  }
	| {
			code: "citation-quote-too-long";
			location?: Location;
			message: string;
			severity: "error";
	  };

/** Marks text with the excerpts of the sources that support it. */
export default defineTag({
	attributes: {
		// `[{ source, quote }, …]`: every excerpt supporting the marked text.
		citations: { required: false, type: Array },
		// Single-excerpt form of older content.
		quote: { required: false, type: String },
		source: { required: false, type: String },
	},
	check: ({ nodes }) =>
		nodes.flatMap(({ node }) =>
			readCiteCitations(node.attributes).problems.map((problem): CiteDiagnostic => {
				if (problem.kind === "source-invalid") {
					return {
						code: "citation-source-invalid",
						location: node.location,
						message: `Invalid citation source: "${problem.source}".`,
						severity: "error",
						source: problem.source,
					};
				}
				if (problem.kind === "quote-too-long") {
					return {
						code: "citation-quote-too-long",
						location: node.location,
						message: `Citation quotes may contain at most ${MAX_CITATION_QUOTE_LENGTH} characters.`,
						severity: "error",
					};
				}
				return {
					code: "citation-malformed",
					location: node.location,
					message:
						"A citation needs either source/quote or a citations list of { source, quote } entries.",
					severity: "error",
				};
			}),
		),
	content: ["text", "strong", "em", "code", "inline"],
	description: "Marks text with the excerpts of the sources that support it.",
	message: (diagnostic) => {
		switch (diagnostic.code) {
			case "citation-source-invalid": {
				return `Die Zitatquelle „${diagnostic.source}“ ist ungültig.`;
			}
			case "citation-malformed": {
				return "Ein Zitat benötigt eine Quelle oder eine Liste von Quellen mit Zitaten.";
			}
			case "citation-quote-too-long": {
				return `Zitate dürfen höchstens ${MAX_CITATION_QUOTE_LENGTH} Zeichen enthalten.`;
			}
		}
	},
	name: "cite",
	render: "Cite",
	sanitize: sanitizeCiteTags,
	selfClosing: false,
});
