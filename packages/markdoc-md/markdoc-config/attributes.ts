import type { SchemaAttribute } from "@markdoc/markdoc";

/** Shown in place of a calculated value until all of its inputs are filled in. */
export const CALC_PLACEHOLDER = "…";

/** `round`: decimal places from 0 to 100, or false for none. */
export const roundAttribute: SchemaAttribute = {
	type: [Number, Boolean],
	validate(value) {
		if (
			value === false ||
			(typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100)
		) {
			return [];
		}
		return [
			{
				id: "round-value-invalid",
				level: "error",
				message: "The 'round' attribute must be false or an integer from 0 to 100.",
			},
		];
	},
};
