import { describe, expect, test } from "bun:test";

import { renderTipTapHTML } from "../../conversion";

describe("details editor HTML", () => {
	test("renders the editor HTML the TipTap node parses", () => {
		expect(
			renderTipTapHTML('{% details summary="Laborwerte" open=true %}\nText\n{% /details %}'),
		).toBe('<article><Details open="true" summary="Laborwerte"><p>Text</p></Details></article>');
		expect(renderTipTapHTML("{% details %}\nText\n{% /details %}")).toBe(
			'<article><Details open="false"><p>Text</p></Details></article>',
		);
	});

	test("shows blank lines next to sections as empty editor lines", () => {
		expect(
			renderTipTapHTML(
				'Intro\n{% details summary="A" %}\nText\n{% /details %}\n\nOutro\n\n{% details summary="B" %}\nb\n{% /details %}\n\n{% details summary="C" %}\nc\n{% /details %}',
			),
		).toBe(
			'<article><p>Intro</p><Details open="false" summary="A"><p>Text</p></Details><p></p><p>Outro</p><p></p><Details open="false" summary="B"><p>b</p></Details><p></p><Details open="false" summary="C"><p>c</p></Details></article>',
		);
	});
});
