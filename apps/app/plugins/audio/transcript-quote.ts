import type { TranscriptTiming, TranscriptionResult } from "@/plugins/audio/transcription-types";

export interface TranscriptQuoteMatch {
	/** Seconds: end of the last matched unit. */
	end: number;
	/** Index range of matched units, inclusive. */
	firstUnit: number;
	lastUnit: number;
	/** 1 for an exact normalized match, lower for fuzzy matches. */
	score: number;
	/** Seconds: start of the first matched unit. */
	start: number;
	unit: "segments" | "words";
}

/** Fraction of the normalized quote that may differ (ASR spelling, LLM paraphrase). */
const MAX_ERROR_RATE = 0.25;
/** Bounds fuzzy search to O(window × transcript); longer quotes match head and tail. */
const MAX_FUZZY_QUOTE_CHARACTERS = 240;
const MIN_QUOTE_CHARACTERS = 3;
// Models often prefix a quote with an attribution ("Sprecher 2:", "Patient:").
const ATTRIBUTION_PREFIX = /^\s*[\p{L}\p{N}][\p{L}\p{N} .-]{0,23}:\s+/u;

const normalizeToken = (token: string): string =>
	token
		.normalize("NFKD")
		.toLocaleLowerCase("de")
		.replaceAll(/\p{M}/gu, "")
		.replaceAll("ß", "ss")
		// Search indexes are UTF-16 offsets; astral characters would misalign them.
		.replaceAll(/[^\p{L}\p{N}]|[\u{10000}-\u{10FFFF}]/gu, "");

const tokenize = (text: string): string[] =>
	text
		.split(/[\s\-–—/]+/u)
		.map(normalizeToken)
		.filter(Boolean);

interface SearchText {
	text: string;
	/** Unit index for every character of `text`. */
	units: Int32Array;
}

const buildSearchText = (units: TranscriptTiming[]): SearchText => {
	const parts: string[] = [];
	const owners: number[] = [];
	for (const [index, unit] of units.entries()) {
		for (const token of tokenize(unit.text)) {
			if (parts.length > 0) {
				parts.push(" ");
				owners.push(index);
			}
			parts.push(token);
			owners.push(...Array.from(token, () => index));
		}
	}
	return { text: parts.join(""), units: Int32Array.from(owners) };
};

interface DistanceRow {
	costs: Int32Array;
	/** Text column where the cheapest alignment ending in each column starts. */
	starts: Int32Array;
}

/** One row of the edit-distance table: the previous row extended by one pattern character. */
const extendRow = (
	previous: DistanceRow,
	next: DistanceRow,
	row: number,
	text: string,
	character: string,
) => {
	next.costs[0] = row;
	next.starts[0] = 0;
	for (let column = 1; column < next.costs.length; column += 1) {
		const substitution =
			(previous.costs[column - 1] ?? 0) + (text[column - 1] === character ? 0 : 1);
		const skipPattern = (previous.costs[column] ?? 0) + 1;
		const skipText = (next.costs[column - 1] ?? 0) + 1;
		const best = Math.min(substitution, skipPattern, skipText);
		next.costs[column] = best;
		if (best === substitution) {
			next.starts[column] = previous.starts[column - 1] ?? 0;
		} else {
			next.starts[column] =
				best === skipPattern ? (previous.starts[column] ?? 0) : (next.starts[column - 1] ?? 0);
		}
	}
};

/**
 * Approximate substring search (Sellers): edit distance where the match may
 * start anywhere in `text`. Returns the earliest best match at or after `from`.
 */
const findApproximate = (
	text: string,
	pattern: string,
	from = 0,
): { distance: number; end: number; start: number } | null => {
	const window = text.slice(from);
	if (!window) {
		return null;
	}
	let previous: DistanceRow = {
		costs: new Int32Array(window.length + 1),
		starts: Int32Array.from({ length: window.length + 1 }, (_, column) => column),
	};
	let next: DistanceRow = {
		costs: new Int32Array(window.length + 1),
		starts: new Int32Array(window.length + 1),
	};
	for (const [index, character] of [...pattern].entries()) {
		extendRow(previous, next, index + 1, window, character);
		[previous, next] = [next, previous];
	}
	let best = 1;
	for (let column = 2; column <= window.length; column += 1) {
		if ((previous.costs[column] ?? 0) < (previous.costs[best] ?? 0)) {
			best = column;
		}
	}
	return {
		distance: previous.costs[best] ?? 0,
		end: from + best,
		start: from + (previous.starts[best] ?? 0),
	};
};

const locateInText = (
	text: string,
	quote: string,
): { distance: number; end: number; start: number } | null => {
	const exact = text.indexOf(quote);
	if (exact !== -1) {
		return { distance: 0, end: exact + quote.length, start: exact };
	}
	if (quote.length <= MAX_FUZZY_QUOTE_CHARACTERS) {
		return findApproximate(text, quote);
	}
	const half = MAX_FUZZY_QUOTE_CHARACTERS / 2;
	const head = findApproximate(text, quote.slice(0, half));
	const tail = head ? findApproximate(text, quote.slice(-half), head.start) : null;
	if (!(head && tail)) {
		return null;
	}
	// Middle characters are unchecked; scale both ends' errors to the whole quote.
	return {
		distance: Math.round(((head.distance + tail.distance) / (2 * half)) * quote.length),
		end: tail.end,
		start: head.start,
	};
};

const locateQuoteInUnits = (
	units: TranscriptTiming[],
	unit: TranscriptQuoteMatch["unit"],
	quote: string,
): TranscriptQuoteMatch | null => {
	const normalizedQuote = tokenize(quote).join(" ");
	if (normalizedQuote.length < MIN_QUOTE_CHARACTERS) {
		return null;
	}
	const search = buildSearchText(units);
	const found = locateInText(search.text, normalizedQuote);
	if (!found || found.distance > Math.floor(normalizedQuote.length * MAX_ERROR_RATE)) {
		return null;
	}
	// Trim matched boundary spaces so they never pull in a neighbouring unit.
	let { end, start } = found;
	while (start < end && search.text[start] === " ") {
		start += 1;
	}
	while (end > start && search.text[end - 1] === " ") {
		end -= 1;
	}
	const firstUnit = search.units[start];
	const lastUnit = search.units[end - 1];
	const first = firstUnit === undefined ? undefined : units[firstUnit];
	const last = lastUnit === undefined ? undefined : units[lastUnit];
	if (firstUnit === undefined || lastUnit === undefined || !first || !last) {
		return null;
	}
	return {
		end: last.end,
		firstUnit,
		lastUnit,
		score: 1 - found.distance / normalizedQuote.length,
		start: first.start,
		unit,
	};
};

/**
 * Finds the recording time of a quote that a model cited from a transcript.
 *
 * Matching ignores case, diacritics, punctuation and a leading attribution
 * such as "Patient:" when that fits better, and tolerates small differences (ASR spelling, light
 * paraphrase). Word timing gives exact playback ranges; segment timing is the
 * coarser fallback. Returns null when the transcript has no timing or the
 * quote is not found.
 */
export const locateTranscriptQuote = (
	result: Pick<TranscriptionResult, "segments" | "words">,
	quote: string,
): TranscriptQuoteMatch | null => {
	const unit = result.words?.length ? "words" : "segments";
	const units = result[unit] ?? [];
	if (units.length === 0) {
		return null;
	}
	const full = locateQuoteInUnits(units, unit, quote);
	const unprefixed = quote.replace(ATTRIBUTION_PREFIX, "");
	// The prefix may be an attribution or quoted speech: keep the closer match.
	const stripped = unprefixed === quote ? null : locateQuoteInUnits(units, unit, unprefixed);
	return stripped && (!full || stripped.score > full.score) ? stripped : full;
};
