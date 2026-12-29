import { describe, expect, test } from "bun:test";

import { evaluateFormula, getFormulaVariables } from "../parse/formula";
import { analyzeMarkdocTemplate } from "../parse/parse-markdoc-to-inputs";

describe("formula parse cache", () => {
	test("reuses a parsed formula without sharing values or variable lists between callers", () => {
		const formula = "[weight] * 2 - [height] + PI*0";
		expect(evaluateFormula(formula, { weight: 30, height: 10 })).toBe(50);
		expect(evaluateFormula(formula, { weight: 10, height: 30 })).toBe(-10);
		expect(evaluateFormula(formula, { weight: 10 })).toBeUndefined();

		getFormulaVariables(formula).push("injected");
		expect(getFormulaVariables(formula)).toEqual(["weight", "height"]);
		expect(evaluateFormula("[weight] +", { weight: 1 })).toBeUndefined();
		expect(() => getFormulaVariables("[weight] +")).toThrow();
	});
});

describe("template analysis performance", () => {
	test("validates, transforms, and discovers 1,000 inputs within the interaction budget", () => {
		const content = Array.from(
			{ length: 1000 },
			(_, index) => `{% info "value_${index}" type="number" /%}`,
		).join("\n");
		const startedAt = performance.now();
		const analysis = analyzeMarkdocTemplate(content);
		const elapsed = performance.now() - startedAt;

		expect(analysis.diagnostics).toEqual([]);
		expect(analysis.inputs).toHaveLength(1000);
		expect(elapsed).toBeLessThan(500);
	});
});
