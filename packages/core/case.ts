import type { TemplateLanguage } from "markdoc-md/config";
import {
	analyzeMarkdocTemplate,
	getFormulaVariables,
	parseMarkdocToInputs,
	resolveCalculatedValues,
	toBooleanValue,
} from "markdoc-md/parse";
import type { VariableType } from "markdoc-md/parse";

import { letterParts, tagBlocks } from "./sections";

/**
 * The case and what `fill` sends back, without server dependencies, so hosts keep the
 * case in the browser: which tags a template has, how an event of `fill` changes the
 * case, and which value each tag shows.
 */

type Scalar = string | number | boolean;
/** One entry of a list: its fields by name. */
export type Entry = Record<string, Scalar>;
export type Value = Scalar | Entry[];

const isSame = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** Whether a value typed by hand empties its tag: no text, or a list without entries. */
export const isEmptied = (value: Value | undefined) =>
	value === "" || (Array.isArray(value) && value.length === 0);

/** Who set a tag's value. Manual beats AI, AI beats a source. */
export type Origin = "manual" | "ai" | "source";

/** What each tag holds, by name: one value per origin. A manual `""` or `[]` means emptied by hand. */
export type TagValues = Record<string, Partial<Record<Origin, Value>>>;

/** One case: the Hintergrundinformationen and the values of every tag, `ai` texts included. */
export interface Case {
	background: string;
	values: TagValues;
}

/** A tag `fill` can fill: a field (`info`, `switch` …) or an `{% ai %}` text. */
export interface FillableTag {
	description?: string;
	/** A list's fields of one entry. */
	fields?: FillableTag[];
	/** What the `ai` tag asks for. */
	instruction?: string;
	kind: "field" | "ai";
	/** A field's name, or an `ai` tag's position: `verlauf/1` in section `verlauf`, `/1` outside. */
	name: string;
	options?: string[];
	/** Sections the tag stands in, or whose calculations need it. */
	sections: string[];
	/** A field's type; `enum` comes with `options`. */
	type?: VariableType;
	unit?: string;
}

export type FillEvent =
	/** Part of an `ai` text while it is written. */
	| { tag: string; text: string; type: "delta" }
	| {
			/** Tags emptied by hand when the run started, which this run may fill again. */
			emptied: string[];
			origin: "ai" | "source";
			/** What was asked for; a tag missing from `values` was not found. */
			tags: string[];
			type: "values";
			values: Record<string, Value>;
	  }
	| { message: string; tags: string[]; type: "error" };

/** A piece of a template's text: fixed text, or an `ai` tag with its position. */
export type LetterSegment = { text: string } | { instruction: string; name: string };

/** A part's text cut at its `ai` tags, each named by its position in `section` (`""` outside). */
export const letterSegments = (content: string, section = "", start = 0): LetterSegment[] => {
	const segments: LetterSegment[] = [];
	let rest = 0;
	let count = start;
	for (const block of tagBlocks(content, "ai")) {
		if (content.slice(rest, block.start).trim()) {
			segments.push({ text: content.slice(rest, block.start) });
		}
		count += 1;
		segments.push({ instruction: block.content.trim(), name: `${section}/${count}` });
		rest = block.end;
	}
	if (content.slice(rest).trim()) {
		segments.push({ text: content.slice(rest) });
	}
	return segments;
};

/** The text with each `ai` tag replaced; `write` gets its number and its place in `content`. */
const replaceAi = (
	content: string,
	write: (index: number, block: { end: number; start: number }) => string,
) => {
	let text = "";
	let rest = 0;
	for (const [index, block] of tagBlocks(content, "ai").entries()) {
		text += content.slice(rest, block.start) + write(index, block);
		rest = block.end;
	}
	return text + content.slice(rest);
};

/**
 * A part's text with each `ai` tag as `{% ai name="…" /%}`, named as in `letterSegments`,
 * so a page renders it in place, also inside a `switch` or `condition` case. A tag that shares
 * its line with other text is marked `inline`.
 */
const namedAiTags = (content: string, section: string, first: number) =>
	replaceAi(content, (index, { end, start }) => {
		const before = content.slice(content.lastIndexOf("\n", start - 1) + 1, start);
		const after = content.slice(end).split("\n", 1)[0] ?? "";
		const inline = before.trim() || after.trim() ? " inline=true" : "";
		return `{% ai name="${section}/${first + index + 1}"${inline} /%}`;
	});

/**
 * Each part of a letter with its segments and its `markdoc`, the text with named `ai` tags;
 * `ai` tags outside sections count across the letter.
 */
export const letterPieces = (content: string) => {
	let outside = 0;
	return letterParts(content).map((part) => {
		const start = part.id ? 0 : outside;
		const segments = letterSegments(part.content, part.id ?? "", start);
		if (!part.id) {
			outside += segments.filter((segment) => "name" in segment).length;
		}
		return { ...part, markdoc: namedAiTags(part.content, part.id ?? "", start), segments };
	});
};

const withoutAi = (content: string) => replaceAi(content, () => "");

/** Every tag `fill` can fill. `calc` is markdoc-md's to compute, but the numbers it needs are fields. */
export const fillableTags = (
	content: string,
	{ config }: Pick<TemplateLanguage, "config">,
): FillableTag[] => {
	const all = analyzeMarkdocTemplate(withoutAi(content), config);
	const contracts = new Map(all.variables.map((variable) => [variable.name, variable]));
	// A list is one tag; the fields of its entries, named `list.field`, belong to it.
	const lists = all.variables.filter(({ type }) => type === "list").map(({ name }) => name);
	const isInList = (name: string) => lists.some((list) => name.startsWith(`${list}.`));
	// A part's fields with the numbers its calculations need, also through other calculations.
	const fieldsOf = (text: string): string[] => {
		const found = new Set<string>();
		const visit = (name: string) => {
			if (found.has(name)) {
				return;
			}
			found.add(name);
			const formula = contracts.get(name)?.formula;
			for (const dependency of formula ? getFormulaVariables(formula) : []) {
				visit(dependency);
			}
		};
		for (const { name } of analyzeMarkdocTemplate(text, config).variables) {
			if (!isInList(name)) {
				visit(name);
			}
		}
		return [...found].filter((name) => !contracts.get(name)?.roles.computed);
	};
	const pieces = letterPieces(content);
	const sections = new Map<string, string[]>();
	for (const piece of pieces) {
		if (piece.id) {
			for (const name of fieldsOf(withoutAi(piece.content))) {
				sections.set(name, [...(sections.get(name) ?? []), piece.id]);
			}
		}
	}
	const field = (name: string): FillableTag => {
		const contract = contracts.get(name);
		return {
			description: contract?.description,
			...(contract?.type === "list"
				? {
						fields: all.variables
							.filter((entry) => entry.name.startsWith(`${name}.`) && !entry.roles.computed)
							.map((entry) => ({ ...field(entry.name), name: entry.name.slice(name.length + 1) })),
					}
				: {}),
			kind: "field",
			name,
			options: contract?.options,
			sections: sections.get(name) ?? [],
			// A number only a formula names has no contract of its own.
			type: contract?.type ?? "number",
			unit: contract?.unit,
		};
	};
	return [
		...fieldsOf(withoutAi(content)).map(field),
		...pieces.flatMap((piece) =>
			piece.segments.flatMap((segment) =>
				"name" in segment
					? [
							{
								instruction: segment.instruction,
								kind: "ai" as const,
								name: segment.name,
								sections: piece.id ? [piece.id] : [],
							},
						]
					: [],
			),
		),
	];
};

const ORDER: Origin[] = ["manual", "ai", "source"];

/** What a tag shows, where it comes from, and the AI's value when one typed by hand hides it. */
export interface ShownValue {
	origin: Origin;
	suggestion?: { value: Value };
	value: Value;
}

/** What each tag shows; a tag emptied by hand shows `""`, one without a value is missing. */
export const shownValues = (values: TagValues): Record<string, ShownValue> =>
	Object.fromEntries(
		Object.entries(values).flatMap(([name, layers]): [string, ShownValue][] => {
			const origin = ORDER.find((key) => layers[key] !== undefined);
			const value = origin && layers[origin];
			if (!origin || value === undefined) {
				return [];
			}
			const hidden = origin === "manual" && layers.ai !== undefined && !isSame(layers.ai, value);
			return [
				[name, { origin, value, ...(hidden ? { suggestion: { value: layers.ai as Value } } : {}) }],
			];
		}),
	);

/**
 * What a part of the letter is rendered with: the shown values and every calculation of the whole
 * template, so a part also knows the results of calculations that stand in another one.
 */
export const letterVariables = (
	content: string,
	shown: Record<string, ShownValue>,
	{ config }: Pick<TemplateLanguage, "config">,
): Record<string, ShownValue | Value> => {
	const values = Object.fromEntries(
		Object.entries(shown).map(([name, { value }]) => [name, value]),
	);
	const resolved = resolveCalculatedValues(
		parseMarkdocToInputs(withoutAi(content), config),
		values,
	) as Record<string, Value | undefined>;
	return Object.fromEntries(
		Object.entries(resolved).flatMap(([name, value]): [string, ShownValue | Value][] => {
			if (value === undefined) {
				return [];
			}
			const state = shown[name];
			return [[name, state ? { ...state, value } : value]];
		}),
	);
};

/** The case after one event of `fill`. Deltas change nothing: the host shows them while they stream. */
export const applyEvent = (current: Case, event: FillEvent): Case => {
	if (event.type !== "values") {
		return current;
	}
	const values = { ...current.values };
	for (const name of event.tags) {
		const layers = Object.fromEntries(
			Object.entries(values[name] ?? {}).filter(([origin]) => origin !== event.origin),
		) as Partial<Record<Origin, Value>>;
		const value = event.values[name];
		// A source value the AI confirms stays a source value, with its evidence.
		const confirmed = event.origin === "ai" && value !== undefined && isSame(layers.source, value);
		const next = value === undefined || confirmed ? layers : { ...layers, [event.origin]: value };
		// Emptied by hand and found again: the new value shows.
		values[name] =
			event.emptied.includes(name) && isEmptied(next.manual) && value !== undefined
				? Object.fromEntries(Object.entries(next).filter(([origin]) => origin !== "manual"))
				: next;
	}
	return { ...current, values };
};

/** A field's answer as the template stores it, or `undefined` when it does not fit the field. */
export const toFieldValue = (tag: FillableTag, raw: unknown): Value | undefined => {
	if (raw === null || raw === undefined || raw === "") {
		return undefined;
	}
	switch (tag.type) {
		case "list": {
			const entries = (Array.isArray(raw) ? raw : []).flatMap((item: Record<string, unknown>) => {
				const entry = Object.fromEntries(
					(tag.fields ?? []).flatMap((column) => {
						const value = toFieldValue(column, item?.[column.name]);
						return value === undefined || Array.isArray(value) ? [] : [[column.name, value]];
					}),
				) as Entry;
				return Object.keys(entry).length > 0 ? [entry] : [];
			});
			return entries.length > 0 ? entries : undefined;
		}
		case "number": {
			const number = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
			return Number.isFinite(number) ? number : undefined;
		}
		case "boolean": {
			return typeof raw === "boolean" ? raw : toBooleanValue(String(raw));
		}
		case "date": {
			const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(raw));
			// The inline date field keeps German dates.
			return match ? `${match[3]}.${match[2]}.${match[1]}` : undefined;
		}
		case "enum": {
			return tag.options?.includes(String(raw)) ? String(raw) : undefined;
		}
		default: {
			return String(raw);
		}
	}
};
