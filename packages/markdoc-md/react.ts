"use client";

export { DynamicMarkdocRenderer } from "./render/components/dynamic-markdoc-renderer";
export type { DynamicMarkdocRendererProps } from "./render/components/dynamic-markdoc-renderer";
export {
	MarkdocInteractionProvider,
	useMarkdocInteraction,
} from "./render/context/markdoc-interaction-context";
export type { MarkdocInteractionContextType } from "./render/context/markdoc-interaction-context";
export {
	useVariables,
	useVariableState,
	VariableProvider,
} from "./render/context/variable-context";
export type {
	ListEntry,
	ListValue,
	VariableMap,
	Variables,
	VariableState,
	VariableValue,
} from "./render/context/variable-context";
export {
	useVariableContract,
	VariableContractProvider,
} from "./render/context/variable-contract-context";
export { useResolvedVariable } from "./render/hooks/use-resolved-variable";
export type { ResolvedVariable } from "./render/hooks/use-resolved-variable";
export { useCitationModifier } from "./render/hooks/use-citation-modifier";
export { components } from "./render/components/component-map";
export type { MarkdocComponentMap } from "./render/components/component-map";
export * from "./tags/catalog-react";
export { default as renderMarkdocAsReact } from "./render/utils/render-markdoc-as-react";
export type { RenderMarkdocReactOptions } from "./render/utils/render-markdoc-as-react";
