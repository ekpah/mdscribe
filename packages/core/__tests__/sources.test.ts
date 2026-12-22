import { describe, expect, test } from "bun:test";

import { resolveSources } from "markdoc-md/sources";

import { mdscribeSource } from "../sources";

const patient = {
	background: "Bekannte COPD GOLD 3. Labor bei Aufnahme: CRP 48 mg/l, Leukozyten 13,2/nl.",
	sections: {
		befund: "AF 24/min, SpO2 86 % unter Raumluft, CRP: 48",
		verlauf: "CRP bei Entlassung 9 mg/l.",
	},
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

	test("one value in several parts fills the field and cites each part", async () => {
		const result = await resolve(
			`{% info "crp" type="number" source="mdscribe://patient?regex=CRP:? ([0-9]%2B)" /%}`,
		);
		// "verlauf" holds no "CRP <n>" match ("CRP bei …"), so only two parts cite.
		expect(result.values).toEqual({ crp: 48 });
		expect(result.citations.crp).toEqual([
			{ quote: "CRP 48", source: "mdscribe://patient/background" },
			{ quote: "CRP: 48", source: "mdscribe://patient/sections/befund" },
		]);
	});

	test("different values across parts leave the field open", async () => {
		const result = await resolve(
			`{% info "crp" type="number" source="mdscribe://patient?regex=CRP[^0-9]*([0-9]%2B)" /%}`,
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["multiple-results"]);
	});

	test("reads one section, and a whole text without a pattern", async () => {
		const result = await resolve(
			[
				`{% info "spo2" type="number" source="mdscribe://patient/sections/befund?regex=SpO2 ([0-9]%2B)" /%}`,
				`{% info "course" source="mdscribe://patient/sections/verlauf" /%}`,
				`{% info "missing" source="mdscribe://patient/sections/anamnese" /%}`,
			].join("\n"),
		);
		expect(result.values).toEqual({ course: "CRP bei Entlassung 9 mg/l.", spo2: 86 });
		expect(result.citations.course).toEqual([{ source: "mdscribe://patient/sections/verlauf" }]);
		expect(result.diagnostics).toEqual([]);
	});

	test("reports reserved contexts, unknown paths and invalid patterns", async () => {
		const result = await resolve(
			[
				`{% info "name" source="mdscribe://user/name" /%}`,
				`{% info "notes" source="mdscribe://patient/notes" /%}`,
				`{% info "crp" source="mdscribe://patient?regex=CRP (" /%}`,
			].join("\n"),
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map(({ code, primary }) => [primary, code])).toEqual([
			["name", "read-error"],
			["notes", "read-error"],
			["crp", "read-error"],
		]);
	});
});
