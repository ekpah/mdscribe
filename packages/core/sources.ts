import type { Source, SourceMatch } from "markdoc-md/sources";

import type { Case } from "./case";

/**
 * Core's only source: the case, read through `mdscribe://` addresses. No server
 * dependencies, so hosts run it in the browser next to the case.
 *
 * - `mdscribe://patient/background`: the Hintergrundinformationen
 * - `mdscribe://patient`: all of it, for now the same
 *
 * Without `?regex=` an address yields its whole text. With it, each part yields the
 * first capture group of its first match (the whole match without a group). Core cites
 * nothing; citations are a plugin's to add. Templates are trusted, so patterns run
 * without a time limit.
 */
export const mdscribeSource = (patient: Pick<Case, "background">): Source => ({
	scheme: "mdscribe",
	read: (url) => {
		const texts = patientTexts(patient, url);
		const pattern = url.searchParams.get("regex");
		if (pattern === null) {
			return texts.filter((text) => text.trim()).map((text) => ({ value: text.trim() }));
		}
		const regex = new RegExp(pattern);
		return texts.flatMap((text): SourceMatch[] => {
			const match = regex.exec(text);
			if (!match) {
				return [];
			}
			const value = match[1] ?? match[0];
			return value.trim() ? [{ value }] : [];
		});
	},
});

const patientTexts = (patient: Pick<Case, "background">, url: URL): string[] => {
	if (url.host !== "patient") {
		throw new Error(
			`"mdscribe://${url.host}" is not available; Core reads only mdscribe://patient.`,
		);
	}
	const path = url.pathname.replace(/\/+$/u, "");
	if (path === "" || path === "/background") {
		return [patient.background];
	}
	throw new Error(`Unknown patient context path "${url.pathname}".`);
};
