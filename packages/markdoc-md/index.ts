export {
	analyzeMarkdocTemplate,
	default as parseMarkdocToInputs,
} from "./parse/parse-markdoc-to-inputs";
export type {
	BaseInputTag,
	CalcInputTagType,
	CaseInputTagType,
	InfoInputTagType,
	InputTagType,
	MarkdocTemplateAnalysis,
	ScoreInputTagType,
	SwitchInputTagType,
} from "./parse/parse-markdoc-to-inputs";
export {
	normalizeBooleanToString,
	toBooleanValue,
	toFormulaValue,
	toVoiceBooleanValue,
} from "./parse/boolean-coercion";
export {
	evaluateFormula,
	getFormulaVariables,
	isValidFormula,
	renameFormulaVariable,
} from "./parse/formula";
export { calculateCalcValue, resolveCalculatedValues } from "./parse/calculated-values";
export { isBranchVisible, selectedSwitchCases } from "./parse/switch-selection";
export type { BranchVisibility, SwitchSelection } from "./parse/switch-selection";
export {
	CASE_CONDITION_OPERATORS,
	matchesCaseCondition,
	parseConditionCase,
	selectConditionCase,
	toNumericValue,
} from "./parse/case-conditions";
export type {
	CaseCondition,
	CaseConditionOperator,
	ConditionCase,
	MalformedConditionCase,
} from "./parse/case-conditions";
export {
	buildVariableContracts,
	validateMarkdocTagContracts,
} from "./parse/validate-markdoc-tag-contracts";
export type {
	VariableContractDiagnostic,
	MarkdocContractAttribute,
	MarkdocSettingConflict,
	MarkdocTagDiagnostic,
	VariableContract,
	VariableContractsResult,
	VariableType,
	VariableRoles,
} from "./parse/validate-markdoc-tag-contracts";
export { validateMarkdocTemplate } from "./parse/validate-markdoc-template";
export type { MarkdocTemplateDiagnostic } from "./parse/validate-markdoc-template";
export { MAX_CITATION_QUOTE_LENGTH } from "./citations/types";
export type { CitationRequest } from "./citations/types";
export { builtinTagCatalog, markdocConfig } from "./markdoc-config";
export { createTagCatalog, defineTag, variable } from "./markdoc-config/define-tag";
export { markdocMd } from "./template-language";
export type { TemplateLanguage } from "./template-language";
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
export * from "./tags/catalog";
export { sanitizeMarkdocForRendering } from "./render/utils/sanitize-markdoc-for-rendering";
export { resolveSources } from "./sources/resolve-sources";
export type {
	ResolvedSources,
	Source,
	SourceDiagnostic,
	SourceDiagnosticCode,
	SourceMatch,
	SourceValue,
} from "./sources/resolve-sources";
export { MAX_SOURCE_LENGTH, parseSourceUrl } from "./sources/source-url";
export type { SourceUrlProblem } from "./sources/source-url";
