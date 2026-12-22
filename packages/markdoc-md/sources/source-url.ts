/** Longest source address accepted in a `source` attribute or a cite. */
export const MAX_SOURCE_LENGTH = 8192;

export type SourceUrlProblem = "empty" | "not-a-url" | "too-long" | "unencoded-plus";

/**
 * Reads a source address as a URL. markdoc-md knows no schemes: any absolute URL
 * is valid, and the host's registered source for its scheme decides what it means.
 * A raw `+` in the query is rejected because `URLSearchParams` silently reads it as
 * a space; write it as `%2B`.
 */
export const parseSourceUrl = (
	rawSource: unknown,
): { source: string; url: URL } | { problem: SourceUrlProblem; source: string } => {
	const source = typeof rawSource === "string" ? rawSource.trim() : "";
	if (!source) {
		return { problem: typeof rawSource === "string" ? "empty" : "not-a-url", source };
	}
	if (source.length > MAX_SOURCE_LENGTH) {
		return { problem: "too-long", source };
	}
	let url: URL;
	try {
		url = new URL(source);
	} catch {
		return { problem: "not-a-url", source };
	}
	if (url.search.includes("+")) {
		return { problem: "unencoded-plus", source };
	}
	return { source, url };
};

export const describeSourceUrlProblem = (problem: SourceUrlProblem): string => {
	switch (problem) {
		case "empty":
			return "The source is empty.";
		case "not-a-url":
			return "The source must be an absolute URL such as scheme://path.";
		case "too-long":
			return `The source may contain at most ${MAX_SOURCE_LENGTH} characters.`;
		case "unencoded-plus":
			return 'The query contains a raw "+", which URL parsers read as a space. Write it as %2B.';
	}
};
