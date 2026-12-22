import type { Location } from "@markdoc/markdoc";

import type { ScopedTagNode } from "../markdoc-config/define-tag";
import { describeSourceUrlProblem, parseSourceUrl } from "./source-url";

export interface SourceInvalidDiagnostic {
	code: "source-invalid";
	location?: Location;
	message: string;
	severity: "error";
	source: string;
}

/** Reports each `source` attribute that is no valid source address; for the `check` of tags that take one. */
export const checkSources = (nodes: readonly ScopedTagNode[]): SourceInvalidDiagnostic[] =>
	nodes.flatMap(({ node }) => {
		if (node.attributes.source === undefined) {
			return [];
		}
		const parsed = parseSourceUrl(node.attributes.source);
		return "problem" in parsed
			? [
					{
						code: "source-invalid" as const,
						location: node.location,
						message: `Invalid source "${parsed.source}": ${describeSourceUrlProblem(parsed.problem)}`,
						severity: "error" as const,
						source: parsed.source,
					},
				]
			: [];
	});
