import type { Config } from "@markdoc/markdoc";
import { createTagCatalog, markdocConfig } from "markdoc-md/config";
import { validateMarkdocTemplate } from "markdoc-md/parse";
import type { MarkdocTemplateDiagnostic } from "markdoc-md/parse";

import ai from "./ai/tag";
import { isAsideSection, validateTemplateSections } from "./section/sections";
import section from "./section/tag";

/**
 * Tags only this app uses so far, registered the way a host extends markdoc-md:
 * `ai` instructions and `section` parts of a letter. An aside section is the
 * container for `asideOnly` tags.
 */
export const templateTagCatalog = createTagCatalog([ai, section], { aside: isAsideSection });

/** The markdoc-md config with this app's tags; pass it wherever templates are parsed or rendered. */
export const appMarkdocConfig: Config = {
	...markdocConfig,
	tags: { ...markdocConfig.tags, ...templateTagCatalog.tags },
};

/** Complete template validation, including the app's tags and section placement. */
export const validateAppTemplate = (content: string): MarkdocTemplateDiagnostic[] => [
	...validateMarkdocTemplate(content, appMarkdocConfig),
	...validateTemplateSections(content),
];
