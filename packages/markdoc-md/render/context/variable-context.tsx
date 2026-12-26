import React, { createContext, useContext } from "react";

// Define the shape of your variables object to support multiple types
export type VariableValue = string | number | boolean | null | undefined;
/** One entry of a `list` variable: its fields by name. */
export type ListEntry = Record<string, VariableValue>;
/** The value of a `list` variable; lists hold no lists. */
export type ListValue = ListEntry[];
export type VariableMap = Record<string, VariableValue | ListValue>;

const VariableContext = createContext<VariableMap>({});

export const VariableProvider = VariableContext.Provider;

/**
 * Hook to access the Markdoc variables within custom components.
 * Must be used within a component wrapped by VariableProvider (typically via DynamicMarkdocRenderer).
 * Inside a `list`, the current entry's fields shadow nothing and add to the template's variables.
 */
export const useVariables = (): VariableMap => {
	return useContext(VariableContext);
};
