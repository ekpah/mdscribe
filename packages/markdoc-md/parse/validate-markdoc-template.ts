import type { Config, Location, Node } from "@markdoc/markdoc";
import Markdoc from "@markdoc/markdoc";

import { markdocConfig } from "../markdoc-config";
import {
	type MarkdocTagDiagnostic,
	validateMarkdocTagContractsInAst,
} from "./validate-markdoc-tag-contracts";

export type MarkdocTemplateDiagnostic =
	| MarkdocTagDiagnostic
	| {
			code: "markdoc-schema";
			id: string;
			location?: Location;
			message: string;
			severity: "error" | "warning";
	  };

/**
 * Performs the complete validation required at editor and mutation boundaries.
 * Rendering remains tolerant so existing stored templates can still be displayed.
 */
export const validateMarkdocTemplate = (
	content: string,
	config: Config = markdocConfig,
): MarkdocTemplateDiagnostic[] => validateMarkdocTemplateAst(Markdoc.parse(content), config);

/** Internal AST-based path used when a caller already parsed the template. */
export const validateMarkdocTemplateAst = (
	ast: Node,
	config: Config = markdocConfig,
): MarkdocTemplateDiagnostic[] => {
	const diagnostics: MarkdocTemplateDiagnostic[] = Markdoc.validate(ast, config).map(
		(diagnostic) => ({
			code: "markdoc-schema" as const,
			id: diagnostic.error.id,
			location: diagnostic.lines
				? {
						file: undefined,
						start: { line: diagnostic.lines[0] },
						end: { line: diagnostic.lines[1] },
					}
				: undefined,
			message: diagnostic.error.message,
			severity: diagnostic.error.level === "warning" ? ("warning" as const) : ("error" as const),
		}),
	);

	diagnostics.push(...validateMarkdocTagContractsInAst(ast, config));
	return diagnostics;
};
