import { describe, expect, test } from "bun:test";

import type { Config } from "@markdoc/markdoc";
import React from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
	analyzeMarkdocTemplate,
	markdocConfig,
	parseMarkdocToInputs,
	validateMarkdocTemplate,
} from "../index";
import {
	DynamicMarkdocRenderer,
	renderMarkdocAsReact,
	useBranchTag,
	useCalcTag,
	useInfoTag,
	useMarkdocInteraction,
	useVariableState,
} from "../react";
import type { MarkdocComponentMap, VariableValue } from "../react";

describe("public integration APIs", () => {
	test("extends the schema and React component map without replacing defaults", () => {
		const config: Config = {
			...markdocConfig,
			tags: {
				...markdocConfig.tags,
				badge: {
					attributes: { tone: { type: String } },
					children: ["text"],
					render: "Badge",
				},
			},
		};
		const template = `{% badge tone="calm" %}Custom{% /badge %} {% info "name" /%}`;
		expect(validateMarkdocTemplate(template, config)).toEqual([]);

		const Badge = ({ children }: { children?: ReactNode }) =>
			React.createElement("span", { "data-custom-badge": "true" }, children);
		const html = renderToStaticMarkup(
			renderMarkdocAsReact(template, {
				components: { Badge },
				config,
			}),
		);
		expect(html).toContain('data-custom-badge="true"');
		expect(html).toContain('data-markdoc-input="name"');
	});

	test("renders the client component during SSR without browser globals", () => {
		const html = renderToStaticMarkup(
			React.createElement(DynamicMarkdocRenderer, {
				markdocContent: `{% info "name" /%}`,
				variables: { name: "Ada" },
			}),
		);
		expect(html).toContain("Ada");
	});

	test("a variable with its state computes like a plain one and hands components the state", () => {
		const Info: MarkdocComponentMap["Info"] = ({ primary }) => {
			const { value } = useInfoTag({ primary });
			const state = useVariableState(primary);
			return `[${value}|${state?.origin}|${state?.suggestion?.value}]`;
		};
		const html = renderToStaticMarkup(
			React.createElement(DynamicMarkdocRenderer, {
				components: { Info },
				markdocContent: `{% info "gold" type="number" /%}{% info "age" type="number" /%} {% calc formula="[gold] * [age]" /%}`,
				variables: { age: 5, gold: { origin: "manual", suggestion: { value: 3 }, value: 4 } },
			}),
		);
		expect(html).toContain("[4|manual|3][5|undefined|undefined]");
		expect(html).toContain(">20<");
	});

	test("prefers an explicit named calc value over its formula", () => {
		const html = renderToStaticMarkup(
			React.createElement(DynamicMarkdocRenderer, {
				markdocContent: `{% calc primary="risk" formula="[age] * 2" /%}`,
				variables: { age: 4, risk: 11 },
			}),
		);
		expect(html).toContain(">11<");
		expect(html).not.toContain(">8<");
	});

	test("configures decimal-place rounding for calc and numeric info tags", () => {
		const html = renderToStaticMarkup(
			React.createElement(DynamicMarkdocRenderer, {
				markdocContent: [
					`{% calc formula="1 / 3" /%}`,
					`{% calc formula="1 / 3" round=4 /%}`,
					`{% calc formula="1 / 3" round=false /%}`,
					`{% info "measurement" type="number" round=3 /%}`,
				].join(" "),
				variables: { measurement: 1.23456 },
			}),
		);

		expect(html).toContain(">0.33<");
		expect(html).toContain(">0.3333<");
		expect(html).toContain(">0.3333333333333333<");
		expect(html).toContain(">1.235<");
	});

	test("validates round as false or a supported number of decimal places", () => {
		expect(validateMarkdocTemplate(`{% calc "result" formula="1 / 3" round=4 /%}`)).toEqual([]);
		expect(validateMarkdocTemplate(`{% info "value" type="number" round=false /%}`)).toEqual([]);

		for (const round of ["true", "-1", "1.5", "101"]) {
			expect(
				validateMarkdocTemplate(`{% info "value" type="number" round=${round} /%}`),
			).toContainEqual(expect.objectContaining({ id: "round-value-invalid" }));
		}
	});

	test("reports malformed calc formulas through validation and analysis", () => {
		const template = `{% calc primary="risk" formula="[age] +" /%}`;
		const diagnostics = validateMarkdocTemplate(template);
		expect(diagnostics).toContainEqual(
			expect.objectContaining({ code: "markdoc-schema", id: "calc-formula-invalid" }),
		);
		expect(analyzeMarkdocTemplate(template).diagnostics).toEqual(diagnostics);
	});

	test("maps the legacy score alias to the canonical calc implementation", () => {
		const calc = `{% calc primary="risk" formula="[age] * 2" /%}`;
		const score = `{% score primary="risk" formula="[age] * 2" /%}`;
		expect(parseMarkdocToInputs(score)).toEqual(parseMarkdocToInputs(calc));
		expect(parseMarkdocToInputs(score)[0]?.name).toBe("Calc");
		expect(renderToStaticMarkup(renderMarkdocAsReact(score))).toBe(
			renderToStaticMarkup(renderMarkdocAsReact(calc)),
		);
	});

	test("renders malformed built-in tag attributes without throwing", () => {
		const template = `{% info /%} {% calc formula=true /%} {% switch %}{% case %}x{% /case %}{% /switch %}`;
		const html = renderToStaticMarkup(renderMarkdocAsReact(template));
		expect(html).toContain("No formula");
		expect(html).toContain("…");
		expect(html).not.toContain("data-markdoc-input");
	});

	test("custom tag renderers reuse tag semantics through hooks and write variables back", () => {
		let write: ((name: string, value: VariableValue) => void) | undefined;
		const inline: MarkdocComponentMap = {
			Calc: (props) => {
				const { display, isPending } = useCalcTag(props);
				return <output data-pending={String(isPending)}>{display}</output>;
			},
			Condition: (props) => {
				const { selected, selectedIndex } = useBranchTag(props, "condition");
				return <em data-selected={String(selectedIndex)}>{selected}</em>;
			},
			Info: (props) => {
				const { name, value, display } = useInfoTag(props);
				write = useMarkdocInteraction().onVariableChange;
				return (
					<var data-display={String(display)} title={name}>
						{String(value)}
					</var>
				);
			},
			Switch: (props) => {
				const { cases, name, selected, selectedIndex } = useBranchTag(props, "switch");
				return (
					<label>
						<select defaultValue={String(cases[selectedIndex ?? -1]?.primary)} name={name}>
							{cases.map((c) => (
								<option key={c.index} value={c.primary}>
									{c.primary}
								</option>
							))}
						</select>
						{selected}
					</label>
				);
			},
		};
		const source = [
			`{% switch "sex" %}{% case "m" %}Patient{% /case %}{% case "w" %}Patientin, {% info "age" type="number" round=0 /%} J{% /case %}{% /switch %}`,
			`{% condition primary="age" %}{% case lt=18 %}minor{% /case %}{% case default=true %}adult{% /case %}{% /condition %}`,
			`{% calc primary="bmi" formula="[weight] / [height]" round=1 /%}`,
		].join(" ");
		const changes: [string, unknown][] = [];
		const html = renderToStaticMarkup(
			<DynamicMarkdocRenderer
				components={inline}
				markdocContent={source}
				onVariableChange={(name, value) => changes.push([name, value])}
				variables={{ age: 71.6, sex: "w", weight: 10 }}
			/>,
		);

		// The switch lists both cases, selects the second, and renders only its content,
		// including the nested info, which gets the raw value and the rounded display.
		expect(html).toContain('<option value="m">m</option><option value="w" selected="">w</option>');
		expect(html).toContain('Patientin, <var data-display="72" title="age">71.6</var> J');
		expect(html).not.toContain(">Patient<");
		expect(html).toContain('<em data-selected="1">adult</em>');
		expect(html).toContain('<output data-pending="true">…</output>');

		write?.("age", 12);
		expect(changes).toEqual([["age", 12]]);

		write = () => {};
		renderToStaticMarkup(
			<DynamicMarkdocRenderer
				components={inline}
				markdocContent={source}
				variables={{ sex: "w" }}
			/>,
		);
		expect(write).toBeUndefined();
	});
});
