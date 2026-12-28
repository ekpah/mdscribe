import { describe, expect, test } from "bun:test";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { analyzeMarkdocTemplate } from "../../parse/parse-markdoc-to-inputs";
import { DynamicMarkdocRenderer, useInfoTag, useMarkdocInteraction } from "../../react";
import type { InfoProps, MarkdocComponentMap } from "../../react";

const POLYPS = `Polypen bei {% info "patient" /%}:

{% list "polypen" label="Polyp" description="Jeder abgetragene Polyp" %}
- {% switch "lage" %}{% case "Sigma" /%}{% case "Rektum" /%}{% /switch %}, {% info "groesse" type="number" unit="mm" /%} mm
  {% condition primary="groesse" %}{% case gte=10 %}Großer Polyp.{% /case %}{% /condition %}
{% /list %}
`;

describe("list contracts and inputs", () => {
	test("entry fields get contracts under list.field and stay out of the template's inputs", () => {
		const { diagnostics, inputs, variables } = analyzeMarkdocTemplate(POLYPS);
		expect(diagnostics).toEqual([]);
		const contracts = Object.fromEntries(variables.map((contract) => [contract.name, contract]));
		expect(contracts.polypen?.domain).toBe("list");
		expect(contracts.polypen?.description).toBe("Jeder abgetragene Polyp");
		expect(contracts["polypen.groesse"]?.domain).toBe("number");
		expect(contracts["polypen.groesse"]?.unit).toBe("mm");
		expect(contracts["polypen.lage"]?.domain).toBe("enum");
		expect(contracts.groesse).toBeUndefined();

		expect(inputs.map((input) => [input.name, input.attributes.primary])).toEqual([
			["Info", "patient"],
			["List", "polypen"],
		]);
		const list = inputs[1]!;
		expect(list.attributes).toMatchObject({ label: "Polyp", primary: "polypen" });
		expect(list.children.map((input) => input.attributes.primary)).toEqual(["lage", "groesse"]);
		expect(list.children[1]?.attributes).toMatchObject({ type: "number", unit: "mm" });
	});

	test("rejects nested lists and entry fields that hide a template variable", () => {
		const nested = analyzeMarkdocTemplate(
			`{% list "a" %}{% list "b" %}{% info "x" /%}{% /list %}{% /list %}`,
		).diagnostics;
		expect(nested.map((diagnostic) => diagnostic.code)).toContain("list-nested");

		const shadow = analyzeMarkdocTemplate(
			`{% info "datum" type="date" /%}{% list "termine" %}{% info "datum" type="date" /%}{% /list %}`,
		).diagnostics;
		expect(shadow).toContainEqual(
			expect.objectContaining({
				code: "list-field-shadows-variable",
				list: "termine",
				variable: "datum",
			}),
		);
	});

	test("the same field name in two lists is two variables", () => {
		const { diagnostics } = analyzeMarkdocTemplate(
			`{% list "a" %}{% info "wert" type="number" /%}{% /list %}{% list "b" %}{% info "wert" /%}{% /list %}`,
		);
		expect(diagnostics).toEqual([]);
	});
});

describe("list rendering", () => {
	test("repeats its content per entry with that entry's values, and reads template variables", () => {
		const html = renderToStaticMarkup(
			<DynamicMarkdocRenderer
				markdocContent={`{% list "polypen" %}{% info "groesse" /%} mm bei {% info "patient" /%}; {% condition primary="groesse" %}{% case gte=10 %}groß{% /case %}{% case default=true %}klein{% /case %}{% /condition %}
{% /list %}`}
				variables={{
					patient: "Frau M.",
					polypen: [{ groesse: 6 }, { groesse: 12 }],
				}}
			/>,
		);
		expect(html.match(/6<\/span>.*?Frau M\..*?klein/s)).not.toBeNull();
		expect(html.match(/12<\/span>.*?Frau M\..*?groß/s)).not.toBeNull();
		expect(html).not.toMatch(/6<\/span>[^]*?groß[^]*?12/);
	});

	test("join stands between entries, never after the last one", () => {
		const render = (polypen: { groesse: number }[]) =>
			renderToStaticMarkup(
				<DynamicMarkdocRenderer
					markdocContent={`A {% list "polypen" join=" und " %}{% info "groesse" /%} mm{% /list %}.`}
					variables={{ polypen }}
				/>,
			).replace(/<[^>]+>/g, "");
		expect(render([{ groesse: 6 }])).toBe("A 6 mm.");
		expect(render([{ groesse: 6 }, { groesse: 12 }, { groesse: 4 }])).toBe(
			"A 6 mm und 12 mm und 4 mm.",
		);
	});

	test("renders nothing without entries", () => {
		const html = renderToStaticMarkup(
			<DynamicMarkdocRenderer
				markdocContent={`A{% list "polypen" %}EINTRAG{% info "groesse" /%}{% /list %}B`}
				variables={{}}
			/>,
		);
		expect(html).not.toContain("EINTRAG");
	});

	test("an edit inside an entry writes the whole list, and template fields stay global", () => {
		let write: ((name: string) => void) | undefined;
		const Writer = (props: InfoProps) => {
			const { name } = useInfoTag(props);
			const { onVariableChange } = useMarkdocInteraction();
			if (name === "groesse" && !write) {
				write = (field) => onVariableChange?.(field, field === "groesse" ? 8 : "Herr K.");
			}
			return null;
		};
		const changes: [string, unknown][] = [];
		renderToStaticMarkup(
			<DynamicMarkdocRenderer
				components={{ Info: Writer } satisfies MarkdocComponentMap}
				markdocContent={`{% info "patient" /%}{% list "polypen" %}{% info "groesse" type="number" /%}{% /list %}`}
				onVariableChange={(name, value) => changes.push([name, value])}
				variables={{ polypen: [{ groesse: 6 }, { groesse: 12 }] }}
			/>,
		);
		write?.("groesse");
		write?.("patient");
		expect(changes).toEqual([
			["polypen", [{ groesse: 8 }, { groesse: 12 }]],
			["patient", "Herr K."],
		]);
	});
});
