import { builtinTagCatalog } from "./markdoc-config";

export { builtinTagCatalog, markdocConfig, markdocConfig as default } from "./markdoc-config";
export { CALC_PLACEHOLDER, roundAttribute } from "./markdoc-config/attributes";
export { immediateChildTags } from "./markdoc-config/child-tags";
export { showLineGapsAsEmptyLines } from "./render/utils/line-flow";
export { createTagCatalog, defineTag, variable } from "./markdoc-config/define-tag";
export type {
	DiagnosticOf,
	ScopedTagNode,
	TagCatalog,
	TagCatalogOptions,
	TagCheckContext,
	TagDefinition,
	TagDiagnostic,
	TagSchemaDiagnostic,
	TagVariable,
	TagVariableAttribute,
	TagVariableReference,
} from "./markdoc-config/define-tag";
export { markdocMd } from "./template-language";
export type { TemplateLanguage } from "./template-language";
export * from "./tags/catalog";

/** The built-in tags' Markdoc schemas, keyed by tag name. */
export const tags = builtinTagCatalog.tags;
