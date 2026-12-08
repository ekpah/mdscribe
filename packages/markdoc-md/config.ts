export { markdocConfig, markdocConfig as default } from "./markdoc-config";
export { CALC_PLACEHOLDER, DEFAULT_DETAILS_SUMMARY } from "./markdoc-config/tags/helpers/config";
export { default as tags } from "./markdoc-config/tags/helpers/config";
export { createTagCatalog, defineTag, variable } from "./markdoc-config/define-tag";
export type {
	TagCatalog,
	TagCatalogOptions,
	TagDefinition,
	TagVariableAttribute,
	TagVariableReference,
} from "./markdoc-config/define-tag";
