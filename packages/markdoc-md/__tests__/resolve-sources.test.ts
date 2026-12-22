import { describe, expect, test } from "bun:test";

import type { Source, SourceMatch } from "../sources";
import { resolveSources } from "../sources";

/** A source that answers each address with fixed matches, keyed by the address. */
const fixedSource = (scheme: string, answers: Record<string, SourceMatch[]>): Source => ({
	scheme,
	read: (url) => answers[url.href] ?? [],
});

describe("resolveSources", () => {
	test("routes by scheme and converts the value to the variable's type", async () => {
		const lab = fixedSource("lab", {
			"lab://crp": [{ citation: { quote: "CRP 48", source: "lab://report" }, value: "48" }],
			"lab://fev1": [{ value: "1,25" }],
			"lab://copd": [{ value: "true" }],
		});
		const other = fixedSource("other", { "other://crp": [{ value: "999" }] });
		const result = await resolveSources(
			[
				`{% info "crp" type="number" source="lab://crp" /%}`,
				`{% info "fev1" type="number" source="lab://fev1" /%}`,
				`{% switch "copd" type="boolean" source="lab://copd" %}{% /switch %}`,
				`{% info "note" source="other://crp" /%}`,
			].join("\n"),
			{ sources: [other, lab] },
		);
		expect(result.values).toEqual({ copd: true, crp: 48, fev1: 1.25, note: "999" });
		expect(result.citations).toEqual({ crp: [{ quote: "CRP 48", source: "lab://report" }] });
		expect(result.diagnostics).toEqual([]);
	});

	test("leaves lists and the fields of their entries out", async () => {
		const result = await resolveSources(
			`{% list "stays" source="lab://a" %}{% info "ward" source="lab://a" /%}{% /list %} {% info "name" source="lab://a" /%}`,
			{ sources: [fixedSource("lab", { "lab://a": [{ value: "x" }] })] },
		);
		expect(result).toEqual({ citations: {}, diagnostics: [], values: { name: "x" } });
	});

	test("one value found twice fills the field with both citations", async () => {
		const result = await resolveSources(`{% info "hr" type="number" source="lab://hr" /%}`, {
			sources: [
				fixedSource("lab", {
					"lab://hr": [
						{ citation: { quote: "HF 104", source: "lab://a" }, value: "104" },
						{ citation: { quote: "Puls 104/min", source: "lab://b" }, value: 104 },
						{ citation: { quote: "HF 104", source: "lab://a" }, value: "104" },
					],
				}),
			],
		});
		expect(result.values).toEqual({ hr: 104 });
		expect(result.citations.hr).toEqual([
			{ quote: "HF 104", source: "lab://a" },
			{ quote: "Puls 104/min", source: "lab://b" },
		]);
	});

	test("leaves a variable open on a miss, a conflict, a misfit or an unknown scheme", async () => {
		const throwing: Source = {
			scheme: "broken",
			read: () => {
				throw new Error("Invalid regular expression");
			},
		};
		const result = await resolveSources(
			[
				`{% info "none" source="lab://none" /%}`,
				`{% info "crp" type="number" source="lab://crp" /%}`,
				`{% info "spo2" type="number" source="lab://spo2" /%}`,
				`{% info "audio" source="audio://rec-1" /%}`,
				`{% info "regex" source="broken://x" /%}`,
				`{% info "hr" source="fhir://Observation.where(code = '8867-4')" /%}`,
			].join("\n"),
			{
				sources: [
					throwing,
					fixedSource("lab", {
						"lab://crp": [{ value: "48" }, { value: "9" }],
						"lab://spo2": [{ value: "low" }],
					}),
				],
			},
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map(({ code, primary }) => [primary, code])).toEqual([
			["crp", "multiple-results"],
			["spo2", "unsupported-result"],
			["audio", "unsupported-source"],
			["regex", "read-error"],
			["hr", "invalid-source"],
		]);
		expect(result.diagnostics[3]?.message).toBe("Invalid regular expression");
	});

	test("does not read a variable whose mentions disagree on the source", async () => {
		let reads = 0;
		const result = await resolveSources(
			`{% info "crp" source="lab://a" /%} {% info "crp" source="lab://b" /%}`,
			{
				sources: [
					{
						scheme: "lab",
						read: () => {
							reads += 1;
							return [{ value: "48" }];
						},
					},
				],
			},
		);
		expect(reads).toBe(0);
		expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["invalid-template"]);
	});
});
