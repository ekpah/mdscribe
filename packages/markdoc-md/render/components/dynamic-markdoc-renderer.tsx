"use client";

import type { Config } from "@markdoc/markdoc";
import Markdoc from "@markdoc/markdoc";
import { useMemo } from "react";

import type { CitationRequest } from "../../citations/types";
import { resolveCalculatedValues } from "../../parse/calculated-values";
import { extractTemplateInputs } from "../../parse/parse-markdoc-to-inputs";
import { MarkdocInteractionProvider } from "../context/markdoc-interaction-context";
import {
	splitVariables,
	VariableProvider,
	VariableStateProvider,
} from "../context/variable-context";
import type { ListValue, VariableMap, Variables, VariableValue } from "../context/variable-context";
import { VariableContractProvider } from "../context/variable-contract-context";
import { useCitationModifier } from "../hooks/use-citation-modifier";
import renderMarkdocAsReact from "../utils/render-markdoc-as-react";
import { sanitizeMarkdocForRendering } from "../utils/sanitize-markdoc-for-rendering";
import type { MarkdocComponentMap } from "./component-map";

export interface DynamicMarkdocRendererProps {
	/** Preserve the template editor's line structure and portable typography. */
	layout?: "template";
	/**
	 * The raw Markdoc content string.
	 */
	markdocContent: string;
	/**
	 * The template's variables by name: a plain value, or `{ value, origin, citations,
	 * suggestion }` for components that show where a value comes from.
	 */
	variables?: Record<string, unknown> | Variables;
	/**
	 * Optional CSS class name(s) to apply to the wrapping div.
	 * Defaults to 'prose prose-slate grow' if not provided.
	 */
	className?: string;
	/** Additional or replacement React components for custom render names. */
	components?: MarkdocComponentMap;
	/** A complete Markdoc config. */
	config?: Config;
	activeTagName?: string | null;
	/** Called with every excerpt of a cite mark when it is clicked or keyboard-activated. */
	onCitationSelect?: (citations: CitationRequest[]) => void;
	onTagSelect?: (tagName: string) => void;
	/**
	 * Lets custom tag components edit variables; omit for a read-only document. `undefined`
	 * drops what was typed by hand, so the host's own value or a calculation shows again.
	 */
	onVariableChange?: (name: string, value: VariableValue | ListValue) => void;
}

/**
 * Renders Markdoc content dynamically, allowing variable updates
 * without re-parsing the entire Markdoc string.
 *
 * It parses the Markdoc string once (memoized) and then renders the
 * resulting React node tree within a Context Provider.
 * Custom tags within the Markdoc content should use the `useVariables` hook
 * to access and react to changes in the provided `variables` object.
 */
export const DynamicMarkdocRenderer = ({
	markdocContent,
	layout,
	variables,
	activeTagName,
	onCitationSelect,
	onTagSelect,
	onVariableChange,
	// Default class matching Note.tsx
	className = "prose prose-slate grow",
	components,
	config,
}: DynamicMarkdocRendererProps) => {
	const areCitationsHighlighted = useCitationModifier();
	const renderedContent = useMemo(
		() => renderMarkdocAsReact(markdocContent, { components, config, layout }),
		[components, config, layout, markdocContent],
	);
	const { contracts: variableContracts, inputs } = useMemo(
		() =>
			extractTemplateInputs(
				Markdoc.parse(sanitizeMarkdocForRendering(markdocContent, config)),
				config,
			),
		[markdocContent, config],
	);
	// Every named calculation, including hidden ones, resolves before tags read it.
	const { states, values } = useMemo(() => splitVariables(variables ?? {}), [variables]);
	const resolvedVariables = useMemo(
		() => resolveCalculatedValues(inputs, values) as VariableMap,
		[inputs, values],
	);

	return (
		<MarkdocInteractionProvider
			value={{
				activeTagName,
				areCitationsHighlighted,
				onCitationSelect,
				onTagSelect,
				onVariableChange,
			}}
		>
			<VariableContractProvider value={variableContracts}>
				<VariableStateProvider value={states}>
					<VariableProvider value={resolvedVariables}>
						<div className={className}>{renderedContent}</div>
					</VariableProvider>
				</VariableStateProvider>
			</VariableContractProvider>
		</MarkdocInteractionProvider>
	);
};
