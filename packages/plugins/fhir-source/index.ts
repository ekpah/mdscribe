import { evaluate } from "fhirpath";
import fhirpathR4 from "fhirpath/fhir-context/r4";
import type { Source, SourceMatch } from "markdoc-md/sources";

type FhirResource = Record<string, unknown> & { id?: unknown; resourceType: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isFhirResource = (value: unknown): value is FhirResource =>
	isRecord(value) && typeof value.resourceType === "string";

/** Every resource in a Bundle, nested document Bundles included. */
const collectFhirResources = (bundle: unknown): FhirResource[] => {
	if (!isFhirResource(bundle) || bundle.resourceType !== "Bundle") {
		throw new Error('The FHIR context must be a resource with resourceType "Bundle".');
	}
	const resources: FhirResource[] = [];
	const visit = (resource: unknown): void => {
		if (!isFhirResource(resource)) {
			return;
		}
		if (resource.resourceType !== "Bundle") {
			resources.push(resource);
			return;
		}
		for (const entry of Array.isArray(resource.entry) ? resource.entry : []) {
			if (isRecord(entry)) {
				visit(entry.resource);
			}
		}
	};
	visit(bundle);
	return resources;
};

const SEARCH_PARAMETERS = new Set(["_count", "_sort", "code", "fhirpath"]);

// The clinically relevant date of a resource, as FHIR search's `date` parameter reads it.
const DATE_FIELDS = [
	"effectiveDateTime",
	"effectiveInstant",
	"issued",
	"recordedDate",
	"onsetDateTime",
	"authoredOn",
	"date",
];

const resourceDate = (resource: FhirResource): number => {
	const period = resource.effectivePeriod;
	const value =
		DATE_FIELDS.map((field) => resource[field]).find((date) => typeof date === "string") ??
		(isRecord(period) ? period.start : undefined);
	const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
	return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

/** `code=system|code` or `code=code`, several separated by commas, as in FHIR token search. */
const matchesCode = (resource: FhirResource, tokens: string): boolean => {
	const codings =
		isRecord(resource.code) && Array.isArray(resource.code.coding) ? resource.code.coding : [];
	return tokens.split(",").some((token) => {
		const [system, code] = token.includes("|") ? token.split("|", 2) : [undefined, token];
		return codings.some(
			(coding) =>
				isRecord(coding) &&
				coding.code === code &&
				(system === undefined || system === "" || coding.system === system),
		);
	});
};

const isPrimitive = (value: unknown): value is SourceMatch["value"] =>
	typeof value === "boolean" || typeof value === "number" || typeof value === "string";

/**
 * Reads `fhir://` addresses from a FHIR R4 Bundle, in the form of a FHIR search plus a
 * FHIRPath that picks the value from each found resource:
 *
 * - `fhir://Observation?code=http://loinc.org|8867-4&_sort=-date&_count=1&fhirpath=value.value`
 * - `fhir://Patient/123?fhirpath=birthDate`
 *
 * Supported search parameters: `code` (token), `_sort` (`date` or `-date`) and `_count`.
 * Any other parameter is an error rather than a filter silently ignored. Each value cites
 * the resource it came from, as `fhir://<type>/<id>`.
 */
export const fhirSource = (bundle: unknown): Source => ({
	scheme: "fhir",
	read: (url) => {
		const type = url.host;
		const id = decodeURIComponent(url.pathname.replace(/^\//u, ""));
		for (const name of url.searchParams.keys()) {
			if (!SEARCH_PARAMETERS.has(name)) {
				throw new Error(`The search parameter "${name}" is not supported.`);
			}
		}
		const expression = url.searchParams.get("fhirpath");
		if (!expression) {
			throw new Error("A fhir:// field source needs a fhirpath parameter that selects the value.");
		}

		let resources = collectFhirResources(bundle).filter(
			(resource) => resource.resourceType === type && (!id || resource.id === id),
		);
		const code = url.searchParams.get("code");
		if (code) {
			resources = resources.filter((resource) => matchesCode(resource, code));
		}
		const sort = url.searchParams.get("_sort");
		if (sort) {
			if (sort !== "date" && sort !== "-date") {
				throw new Error(`Sorting by "${sort}" is not supported; use date or -date.`);
			}
			const direction = sort === "date" ? 1 : -1;
			resources = resources.toSorted((a, b) => direction * (resourceDate(a) - resourceDate(b)));
		}
		const count = url.searchParams.get("_count");
		if (count !== null) {
			const limit = Number(count);
			if (!Number.isInteger(limit) || limit < 1) {
				throw new Error(`_count must be a positive whole number, not "${count}".`);
			}
			resources = resources.slice(0, limit);
		}

		return resources.flatMap((resource) => {
			const citation =
				typeof resource.id === "string"
					? { source: `fhir://${resource.resourceType}/${encodeURIComponent(resource.id)}` }
					: undefined;
			return (evaluate(resource, expression, {}, fhirpathR4) as unknown[]).map((value) => {
				if (!isPrimitive(value)) {
					throw new Error("The FHIRPath must select a string, number or boolean.");
				}
				return { citation, value };
			});
		});
	},
});
