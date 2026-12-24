import { describe, expect, test } from "bun:test";

import { resolveSources } from "markdoc-md/sources";

import { mdscribeSource } from "../sources";

const patient = {
	background:
		"Bekannte COPD GOLD 3. Labor bei Aufnahme: CRP 48 mg/l, Leukozyten 13,2/nl. Entlassung: CRP 9 mg/l.",
};

const resolve = (template: string) =>
	resolveSources(template, { sources: [mdscribeSource(patient)] });

describe("mdscribeSource", () => {
	test("reads the first capture group from the background and cites the match", async () => {
		const result = await resolve(
			`{% info "crp" type="number" unit="mg/l" source="mdscribe://patient/background?regex=CRP:? ([0-9]%2B)" /%}`,
		);
		expect(result.values).toEqual({ crp: 48 });
		expect(result.citations).toEqual({
			crp: [{ quote: "CRP 48", source: "mdscribe://patient/background" }],
		});
	});

	test("reads the whole background without a pattern, also from mdscribe://patient", async () => {
		const result = await resolve(
			[
				`{% info "all" source="mdscribe://patient" /%}`,
				`{% info "gold" type="number" source="mdscribe://patient?regex=GOLD ([0-9])" /%}`,
			].join("\n"),
		);
		expect(result.values).toEqual({ all: patient.background, gold: 3 });
		expect(result.citations.all).toEqual([{ source: "mdscribe://patient/background" }]);
	});

	test("reports reserved contexts, unknown paths and invalid patterns", async () => {
		const result = await resolve(
			[
				`{% info "name" source="mdscribe://user/name" /%}`,
				`{% info "notes" source="mdscribe://patient/notes" /%}`,
				`{% info "befund" source="mdscribe://patient/sections/befund" /%}`,
				`{% info "crp" source="mdscribe://patient?regex=CRP (" /%}`,
			].join("\n"),
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map(({ code, primary }) => [primary, code])).toEqual([
			["name", "read-error"],
			["notes", "read-error"],
			["befund", "read-error"],
			["crp", "read-error"],
		]);
	});
});
