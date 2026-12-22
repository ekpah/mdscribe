import { describe, expect, test } from "bun:test";

import { resolveSources } from "markdoc-md/sources";

import { fhirSource } from "../index";

const observation = (id: string, code: string, value: number, date: string) => ({
	code: { coding: [{ code, system: "http://loinc.org" }] },
	effectiveDateTime: date,
	id,
	resourceType: "Observation",
	valueQuantity: { value },
});

// Heart rate 96 on the ward, 104 in the ED, in an unsorted, nested Bundle.
const bundle = {
	entry: [
		{ resource: observation("hr-ward", "8867-4", 96, "2026-12-07T10:00:00Z") },
		{
			resource: {
				entry: [{ resource: observation("hr-ed", "8867-4", 104, "2026-12-08T09:30:00Z") }],
				resourceType: "Bundle",
			},
		},
		{ resource: observation("spo2-ed", "59408-5", 86, "2026-12-08T09:31:00Z") },
		{ resource: { birthDate: "1958-03-02", id: "p1", resourceType: "Patient" } },
	],
	resourceType: "Bundle",
};

const resolve = (template: string) => resolveSources(template, { sources: [fhirSource(bundle)] });

describe("fhirSource", () => {
	test("finds the latest observation by code and cites its resource", async () => {
		const result = await resolve(
			`{% info "hr" type="number" source="fhir://Observation?code=http://loinc.org|8867-4&_sort=-date&_count=1&fhirpath=value.value" /%}`,
		);
		expect(result.values).toEqual({ hr: 104 });
		expect(result.citations).toEqual({ hr: [{ source: "fhir://Observation/hr-ed" }] });
	});

	test("oldest first with _sort=date, and a plain code token", async () => {
		const result = await resolve(
			`{% info "hr" type="number" source="fhir://Observation?code=8867-4&_sort=date&_count=1&fhirpath=value.value" /%}`,
		);
		expect(result.values).toEqual({ hr: 96 });
	});

	test("without _count both heart rates count as different values", async () => {
		const result = await resolve(
			`{% info "hr" type="number" source="fhir://Observation?code=8867-4&fhirpath=value.value" /%}`,
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["multiple-results"]);
	});

	test("reads one resource by id", async () => {
		const result = await resolve(
			`{% info "dob" type="date" source="fhir://Patient/p1?fhirpath=birthDate" /%}`,
		);
		expect(result.values).toEqual({ dob: "1958-03-02" });
	});

	test("rejects unsupported search parameters instead of ignoring the filter", async () => {
		const result = await resolve(
			[
				`{% info "hr" type="number" source="fhir://Observation?code=8867-4&date=ge2026-12-08&fhirpath=value.value" /%}`,
				`{% info "obs" source="fhir://Observation?code=59408-5" /%}`,
				`{% info "pat" source="fhir://Patient/p1?fhirpath=name" /%}`,
			].join("\n"),
		);
		expect(result.values).toEqual({});
		expect(result.diagnostics.map(({ code, message }) => [code, message])).toEqual([
			["read-error", 'The search parameter "date" is not supported.'],
			["read-error", "A fhir:// field source needs a fhirpath parameter that selects the value."],
		]);
	});
});
