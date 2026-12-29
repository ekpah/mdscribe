import type { Config } from "@markdoc/markdoc";

import { builtinTagCatalog, markdocConfig } from "./markdoc-config";
import { createTagCatalog } from "./markdoc-config/define-tag";
import type { TagCatalogOptions, TagDefinition } from "./markdoc-config/define-tag";
import { describeDiagnostic } from "./messages";
import { validateMarkdocTemplate } from "./parse/validate-markdoc-template";
import type { MarkdocTemplateDiagnostic } from "./parse/validate-markdoc-template";

/** What the templates of one host may contain, for everything that reads, checks, shows or edits them. */
export interface TemplateLanguage {
	/** The Markdoc config with the built-in and the host's tags, for parsing and rendering. */
	readonly config: Config;
	/** The host's own tags; the built-in ones are always there. */
	readonly tags: readonly TagDefinition[];
	/** The `prompt` lines of the host's tags, for models that fill templates. */
	readonly guidance: readonly string[];
	/** Everything wrong with a template, warnings included. */
	validate: (content: string) => MarkdocTemplateDiagnostic[];
	/** The German text of a diagnostic. */
	message: (diagnostic: MarkdocTemplateDiagnostic) => string;
}

/** markdoc-md as a host's template language: the built-in tags and the host's own `tags`. */
export const markdocMd = ({
	aside,
	tags = [],
}: TagCatalogOptions & {
	// oxlint-disable-next-line typescript/no-explicit-any -- Definitions report different diagnostics.
	tags?: readonly TagDefinition<any>[];
} = {}): TemplateLanguage => {
	const catalog = createTagCatalog(tags, { aside });
	const config: Config = { ...markdocConfig, tags: { ...markdocConfig.tags, ...catalog.tags } };
	return {
		config,
		guidance: catalog.guidance,
		message: (diagnostic) =>
			catalog.message(diagnostic) ??
			builtinTagCatalog.message(diagnostic) ??
			describeDiagnostic(diagnostic),
		tags,
		validate: (content) => validateMarkdocTemplate(content, config),
	};
};
