import Markdoc from "@markdoc/markdoc";

import type { CitationRequest } from "../citations/resolvers/types";
import { toBooleanValue } from "../parse/boolean-coercion";
import { toNumericValue } from "../parse/case-conditions";
import type { VariableType } from "../parse/validate-markdoc-tag-contracts";
import { buildVariableContracts } from "../parse/validate-markdoc-tag-contracts";
import { describeSourceUrlProblem, parseSourceUrl } from "./source-url";

export type SourceValue = boolean | number | string;

/** One place where a source found a value, with the citation that shows it. */
export interface SourceMatch {
	citation?: CitationRequest;
	value: SourceValue;
}

/**
 * Reads the addresses of one URL scheme. markdoc-md defines no sources itself:
 * hosts and plugins register theirs, such as MDScribe Core's `mdscribe://`.
 */
export interface Source {
	/** The URL scheme without the colon, such as "mdscribe". */
	scheme: string;
	read(url: URL): Promise<SourceMatch[]> | SourceMatch[];
}

export type SourceDiagnosticCode =
	| "invalid-source"
	| "invalid-template"
	| "multiple-results"
	| "read-error"
	| "unsupported-result"
	| "unsupported-source";

export interface SourceDiagnostic {
	code: SourceDiagnosticCode;
	message: string;
	primary: string;
	source: string;
}

export interface ResolvedSources {
	/** Citations of each resolved value, keyed by variable. */
	citations: Record<string, CitationRequest[]>;
	diagnostics: SourceDiagnostic[];
	/** One value per variable whose source found exactly one fitting value. */
	values: Record<string, SourceValue>;
}

/** The value as the variable's type holds it, or undefined when it does not fit. */
const toTypedValue = (value: SourceValue, type: VariableType): SourceValue | undefined => {
	if (type === "number") {
		return toNumericValue(value) ?? undefined;
	}
	if (type === "boolean") {
		return toBooleanValue(value);
	}
	const text = String(value).trim();
	return text || undefined;
};

const toErrorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/**
 * Reads every variable that declares a `source` through the source registered for its
 * scheme. A variable gets a value only when its source finds exactly one value that fits
 * its type; every place it was found becomes a citation. Unregistered schemes, misses
 * and conflicts leave the variable out and never make the template invalid.
 */
export const resolveSources = async (
	template: string,
	options: { sources: readonly Source[] },
): Promise<ResolvedSources> => {
	const resolved: ResolvedSources = { citations: {}, diagnostics: [], values: {} };
	const sourcesByScheme = new Map(
		options.sources.map((source) => [source.scheme.toLowerCase(), source]),
	);
	const { contracts, diagnostics: contractDiagnostics } = buildVariableContracts(
		Markdoc.parse(template),
	);
	const conflicting = new Set(
		contractDiagnostics
			.filter(
				(diagnostic) =>
					diagnostic.code === "variable-type-conflict" ||
					diagnostic.code === "variable-settings-conflict",
			)
			.map((diagnostic) => diagnostic.name),
	);

	// Sources fill single values, so a list and the fields of its entries are left out.
	const lists = [...contracts.values()].filter(({ type }) => type === "list");
	const isInList = (name: string) =>
		lists.some((list) => name === list.name || name.startsWith(`${list.name}.`));

	// Sources are read concurrently; diagnostics keep the template's order.
	const diagnostics: SourceDiagnostic[][] = [];
	await Promise.all(
		[...contracts.values()].map(async ({ name: primary, source: rawSource, type }, index) => {
			if (!rawSource || isInList(primary)) {
				return;
			}
			const report = (code: SourceDiagnosticCode, message: string) => {
				diagnostics[index] = [{ code, message, primary, source: rawSource }];
			};
			if (conflicting.has(primary)) {
				report("invalid-template", `The mentions of "${primary}" conflict.`);
				return;
			}
			const parsed = parseSourceUrl(rawSource);
			if ("problem" in parsed) {
				report("invalid-source", describeSourceUrlProblem(parsed.problem));
				return;
			}
			const scheme = parsed.url.protocol.slice(0, -1);
			const source = sourcesByScheme.get(scheme);
			if (!source) {
				report("unsupported-source", `No source is registered for "${scheme}:".`);
				return;
			}

			let matches: SourceMatch[];
			try {
				matches = await source.read(parsed.url);
			} catch (error) {
				report("read-error", toErrorMessage(error));
				return;
			}
			if (matches.length === 0) {
				return;
			}
			const values = matches.map((match) => toTypedValue(match.value, type));
			if (values.some((value) => value === undefined)) {
				report("unsupported-result", `The source found a value that is not a valid ${type}.`);
				return;
			}
			const distinct = new Set(values);
			if (distinct.size > 1) {
				report(
					"multiple-results",
					`The source found ${distinct.size} different values; exactly one is required.`,
				);
				return;
			}
			resolved.values[primary] = values[0] as SourceValue;
			const citations = new Map<string, CitationRequest>();
			for (const { citation } of matches) {
				if (citation) {
					citations.set(JSON.stringify([citation.source, citation.quote]), citation);
				}
			}
			if (citations.size > 0) {
				resolved.citations[primary] = [...citations.values()];
			}
		}),
	);
	resolved.diagnostics = diagnostics.flat();
	return resolved;
};
