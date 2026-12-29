import type { Config } from "@markdoc/markdoc";
import { ai } from "markdoc-md-editor/template-tags/ai";
import { createTagCatalog, isAsideSection, markdocConfig } from "markdoc-md/config";
import { validateMarkdocTemplate } from "markdoc-md/parse";
import type { MarkdocTemplateDiagnostic } from "markdoc-md/parse";

/**
 * Tags only this app uses so far, registered the way a host extends markdoc-md:
 * `ai` instructions. An aside section is the container for `asideOnly` tags.
 */
export const templateTagCatalog = createTagCatalog([ai], { aside: isAsideSection });

/** The markdoc-md config with this app's tags; pass it wherever templates are parsed or rendered. */
export const appMarkdocConfig: Config = {
	...markdocConfig,
	tags: { ...markdocConfig.tags, ...templateTagCatalog.tags },
};

/** Complete template validation, including the app's tags. */
export const validateAppTemplate = (content: string): MarkdocTemplateDiagnostic[] =>
	validateMarkdocTemplate(content, appMarkdocConfig);
