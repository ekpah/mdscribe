import type { FillInputListEntry, FillInputsResult, InputField } from "@/orpc/scribe/types";

type Suggestions = FillInputsResult["suggestions"];

const entryLabel = (list: string, index: number) => `${list} › Eintrag ${index + 1}`;

const describeEntry = (entry: FillInputListEntry) =>
	Object.entries(entry)
		.filter(([, value]) => value !== null && value !== "")
		.map(([field, value]) => `${field}: ${String(value)}`)
		.join(", ");

/**
 * The citation passes cite single values. Each entry of a filled list becomes
 * one text field of its own, so every entry gets its own sources.
 */
export const expandListEntries = (
	inputFields: InputField[],
	suggestions: Suggestions,
): { inputFields: InputField[]; suggestions: Suggestions } => {
	const fields: InputField[] = [];
	const expanded: Suggestions = {};
	for (const field of inputFields) {
		const suggestion = suggestions[field.label];
		if (field.type !== "list") {
			fields.push(field);
			if (suggestion) {
				expanded[field.label] = suggestion;
			}
			continue;
		}
		const entries = Array.isArray(suggestion?.value) ? suggestion.value : [];
		for (const [index, entry] of entries.entries()) {
			const label = entryLabel(field.label, index);
			fields.push({ description: field.description, label, type: "string" });
			expanded[label] = { value: describeEntry(entry) };
		}
	}
	return { inputFields: fields, suggestions: expanded };
};

/** Moves the sources of expanded entries back onto their lists, as `entryCitations`. */
export const collapseListEntries = (
	inputFields: InputField[],
	original: Suggestions,
	cited: Suggestions,
): Suggestions => {
	const lists = new Set(
		inputFields.filter((field) => field.type === "list").map((field) => field.label),
	);
	return Object.fromEntries(
		Object.entries(original).map(([label, suggestion]) => {
			if (!lists.has(label) || !Array.isArray(suggestion.value)) {
				return [label, cited[label] ?? suggestion];
			}
			const entryCitations = suggestion.value.map(
				(_entry, index) => cited[entryLabel(label, index)]?.citations ?? [],
			);
			return [label, { ...suggestion, entryCitations }];
		}),
	);
};
