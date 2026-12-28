"use client";

import type { ReactNode } from "react";
import { Fragment, useMemo } from "react";

import type { VariableContract } from "../../parse/validate-markdoc-tag-contracts";
import { toScopedName } from "../../parse/variables";
import {
	MarkdocInteractionProvider,
	useMarkdocInteraction,
} from "../../render/context/markdoc-interaction-context";
import type { MarkdocInteractionContextType } from "../../render/context/markdoc-interaction-context";
import { useVariables, VariableProvider } from "../../render/context/variable-context";
import type { ListValue, VariableMap, VariableValue } from "../../render/context/variable-context";
import {
	useVariableContracts,
	VariableContractProvider,
} from "../../render/context/variable-contract-context";

export interface ListProps {
	primary: string;
	label?: string;
	description?: string;
	source?: string;
	/** Text between two entries; nothing follows the last one. */
	join?: string;
	/** Whether the list stands inside a sentence rather than around blocks. */
	inline?: boolean;
	children?: ReactNode;
}

const toEntries = (value: unknown): ListValue => (Array.isArray(value) ? value : []);

export interface ListTagState {
	/** The list variable name, or undefined for a malformed tag. */
	name?: string;
	entries: ListValue;
	/** Writes the whole list; undefined in read-only renderers. */
	setEntries?: (entries: ListValue) => void;
	/** The tag's content for one entry, with that entry's fields in scope; callers key it. */
	renderEntry: (index: number) => ReactNode;
}

/**
 * Inside one entry, the tags read the entry's fields by their own names on top
 * of the template's variables, see the entry fields' contracts under those
 * names, and write back into the entry.
 */
const ListEntryScope = ({
	children,
	entries,
	index,
	name,
}: {
	children: ReactNode;
	entries: ListValue;
	index: number;
	name: string;
}) => {
	const variables = useVariables();
	const contracts = useVariableContracts();
	const interaction = useMarkdocInteraction();
	const entry = entries[index] ?? {};
	const scopedVariables = useMemo<VariableMap>(
		() => ({ ...variables, ...entry }),
		[variables, entry],
	);
	const scopedContracts = useMemo(() => {
		if (!contracts) {
			return null;
		}
		const scoped = new Map<string, VariableContract>(contracts);
		const prefix = `${name}.`;
		for (const [key, contract] of contracts) {
			if (key.startsWith(prefix)) {
				scoped.set(key.slice(prefix.length), contract);
			}
		}
		return scoped;
	}, [contracts, name]);
	const scopedInteraction = useMemo<MarkdocInteractionContextType>(() => {
		const { onVariableChange } = interaction;
		const isEntryField = (field: string) =>
			Object.hasOwn(entry, field) || Boolean(contracts?.has(toScopedName(name, field)));
		return {
			...interaction,
			onVariableChange: onVariableChange
				? (field, value) => {
						if (!isEntryField(field)) {
							onVariableChange(field, value);
							return;
						}
						const next = entries.map((item, position) =>
							// Lists hold no lists, so an entry field is always a single value.
							position === index ? { ...item, [field]: value as VariableValue } : item,
						);
						onVariableChange(name, next);
					}
				: undefined,
		};
	}, [contracts, entries, entry, index, interaction, name]);
	return (
		<MarkdocInteractionProvider value={scopedInteraction}>
			<VariableContractProvider value={scopedContracts}>
				<VariableProvider value={scopedVariables}>{children}</VariableProvider>
			</VariableContractProvider>
		</MarkdocInteractionProvider>
	);
};

/** Everything a `list` renderer needs; components only decide how it looks. */
export const useListTag = ({ primary, children }: ListProps): ListTagState => {
	const variables = useVariables();
	const { onVariableChange } = useMarkdocInteraction();
	const name = typeof primary === "string" && primary ? primary : undefined;
	const entries = toEntries(name ? variables[name] : undefined);
	return {
		entries,
		name,
		renderEntry: (index) =>
			name ? (
				<ListEntryScope entries={entries} index={index} name={name}>
					{children}
				</ListEntryScope>
			) : null,
		setEntries: name && onVariableChange ? (next) => onVariableChange(name, next) : undefined,
	};
};

/** Repeats its content once per entry, joined by `join`; an empty list renders nothing. */
export const List = (props: ListProps) => {
	const { entries, renderEntry } = useListTag(props);
	return entries.map((_entry, index) => (
		// oxlint-disable-next-line react/no-array-index-key -- Entries have no identity beyond their position.
		<Fragment key={index}>
			{index > 0 ? props.join : null}
			{renderEntry(index)}
		</Fragment>
	));
};

/** Components by render name. */
export default { List };
