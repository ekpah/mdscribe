import { createContext, useContext } from "react";

import type { CitationRequest } from "../../citations/types";

// Define the shape of your variables object to support multiple types
export type VariableValue = string | number | boolean | null | undefined;
/** One entry of a `list` variable: its fields by name. */
export type ListEntry = Record<string, VariableValue>;
/** The value of a `list` variable; lists hold no lists. */
export type ListValue = ListEntry[];
export type VariableMap = Record<string, VariableValue | ListValue>;

/** A variable's value with what the host knows about it, for components such as inline inputs. */
export interface VariableState {
	/** Where the value was found; set by hosts that cite their sources. */
	citations?: CitationRequest[];
	/** Who set the value: typed by hand, found by an AI, or read from a source. */
	origin?: "ai" | "manual" | "source";
	/** Another value offered beside the current one, which counts only once it is accepted. */
	suggestion?: { citations?: CitationRequest[]; value: VariableValue };
	value: VariableValue | ListValue;
}

/** What a host passes per variable: its plain value, or the value with its state. */
export type Variables = Record<string, VariableState | VariableValue | ListValue>;

const VariableContext = createContext<VariableMap>({});

export const VariableProvider = VariableContext.Provider;

const VariableStateContext = createContext<Record<string, VariableState>>({});

export const VariableStateProvider = VariableStateContext.Provider;

/** Origin, citations and suggestion of a variable; undefined when the host passed a plain value. */
export const useVariableState = (name?: string): VariableState | undefined => {
	const states = useContext(VariableStateContext);
	return name && Object.hasOwn(states, name) ? states[name] : undefined;
};

/** Splits what a host passes into the plain values tags compute with and the states beside them. */
export const splitVariables = (variables: Readonly<Record<string, unknown>>) => {
	const states: Record<string, VariableState> = {};
	const values: Record<string, unknown> = {};
	for (const [name, variable] of Object.entries(variables)) {
		if (typeof variable === "object" && variable !== null && "value" in variable) {
			states[name] = variable as VariableState;
			values[name] = variable.value;
		} else {
			values[name] = variable;
		}
	}
	return { states, values };
};

/**
 * Hook to access the Markdoc variables within custom components.
 * Must be used within a component wrapped by VariableProvider (typically via DynamicMarkdocRenderer).
 * Inside a `list`, the current entry's fields shadow nothing and add to the template's variables.
 */
export const useVariables = (): VariableMap => {
	return useContext(VariableContext);
};
