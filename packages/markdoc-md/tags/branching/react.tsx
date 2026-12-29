"use client";
import type { ReactNode } from "react";
import React from "react";

import { selectSwitchCase } from "../../parse/switch-selection";
import { InteractiveTag } from "../../render/components/interactive-tag";
import { useVariables } from "../../render/context/variable-context";
import { isBooleanSwitch } from "./tag";

export interface CaseProps {
	primary?: string;
	value?: number;
	default?: boolean;
	/** Numeric comparisons of condition cases; arrays align with an array primary. */
	eq?: number | (number | null)[];
	gt?: number | (number | null)[];
	gte?: number | (number | null)[];
	lt?: number | (number | null)[];
	lte?: number | (number | null)[];
	/** Injected by the switch transform: position within the parent switch. */
	index?: number;
	children?: ReactNode;
}

/** The index of the case the enclosing switch or condition renders. */
export type SwitchContextValue = { matchedIndex: number | null } | null;
export const SwitchContext = React.createContext<SwitchContextValue>(null);

export interface SwitchProps {
	primary: string | string[];
	/** The written attribute: `boolean`, or legacy `checkbox`/`string`; see `isBooleanSwitch`. */
	type?: string | null;
	source?: string;
	unit?: string;
	description?: string;
	/** Short display name of a switch; conditions have none. */
	label?: string;
	children?: ReactNode;
}

export interface BranchTagState {
	/** The variable name of a scalar primary; undefined for array conditions. */
	name?: string;
	/** Every case of this occurrence in source order, without content. */
	cases: Omit<CaseProps, "children">[];
	/** Position in `cases` of the case that renders, or null. */
	selectedIndex: number | null;
	/** The selected case's content, including nested tags; null when no case matches. */
	selected: ReactNode;
}

/**
 * Everything a `switch` or `condition` renderer needs; components only decide
 * how it looks. Selection never depends on other occurrences. A numeric or
 * multi-field `switch` is invalid and selects nothing; numeric comparisons
 * belong to `condition`.
 */
export const useBranchTag = (
	{ primary, type, children }: SwitchProps,
	kind: "condition" | "switch",
): BranchTagState => {
	const variables = useVariables();
	const cases = React.Children.toArray(children).map((child) => {
		if (!React.isValidElement(child)) {
			return {};
		}
		const { children: _content, ...attributes } = child.props as CaseProps;
		return attributes;
	});
	const isInvalid = kind === "switch" && (type === "number" || Array.isArray(primary));
	const selectedIndex = isInvalid
		? null
		: selectSwitchCase(
				{
					cases: cases as Record<string, unknown>[],
					primary,
					type: kind === "condition" ? "number" : isBooleanSwitch(type) ? "boolean" : undefined,
				},
				variables,
			);
	return {
		cases,
		name: typeof primary === "string" ? primary : undefined,
		selected:
			selectedIndex === null ? null : (
				<SwitchContext.Provider value={{ matchedIndex: selectedIndex }}>
					{children}
				</SwitchContext.Provider>
			),
		selectedIndex,
	};
};

const Branch = ({ name, selected }: BranchTagState) =>
	selected === null ? null : (
		<InteractiveTag tagName={name}>
			<span className="rounded-md bg-solarized-green px-1 text-white opacity-90">{selected}</span>
		</InteractiveTag>
	);

/** Categorical selection. */
export const Switch = (props: SwitchProps) => <Branch {...useBranchTag(props, "switch")} />;

/** Numeric comparisons belong exclusively to condition. */
export const Condition = (props: SwitchProps) => <Branch {...useBranchTag(props, "condition")} />;

export const Case = ({ index, children }: CaseProps) => {
	const context = React.useContext(SwitchContext);
	if (context === null || typeof index !== "number" || context.matchedIndex !== index) {
		return null;
	}
	return children;
};

/** Components by render name. */
export default { Case, Condition, Switch };
