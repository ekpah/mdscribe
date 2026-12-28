import type { Config } from "@markdoc/markdoc";

import { markdocConfig } from "../../markdoc-config";
import { tagDefinitionsOf } from "../../markdoc-config/define-tag";

/**
 * Repairs source before tolerant rendering with each tag's `sanitize`, e.g.
 * removes structurally broken `cite` delimiters while keeping the visible body.
 * Editor and mutation boundaries still report the original diagnostics.
 */
export const sanitizeMarkdocForRendering = (
	content: string,
	config: Config = markdocConfig,
): string => {
	let sanitized = content;
	for (const definition of tagDefinitionsOf(config).values()) {
		sanitized = definition.sanitize?.(sanitized) ?? sanitized;
	}
	return sanitized;
};
