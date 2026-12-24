import { expect, test } from "bun:test";

import { DynamicMarkdocRenderer } from "markdoc-md/react";
import { renderToStaticMarkup } from "react-dom/server";

import { inlineInputComponents } from "../template-inputs";

const TEMPLATE = `FEV1 {% info "fev1" type="number" /%} l, Quotient {% calc primary="q" formula="[fev1] / [soll]" round=2 %}{% info "fev1" type="number" /%}{% info "soll" type="number" /%}{% /calc %}, Version {% info "version" /%}`;

test("the letter to copy shows numbers with a decimal comma and leaves texts as typed", () => {
	const html = renderToStaticMarkup(
		<DynamicMarkdocRenderer
			components={inlineInputComponents}
			layout="template"
			markdocContent={TEMPLATE}
			variables={{ fev1: 1.25, soll: 2.8, version: "1.25" }}
		/>,
	);
	expect(html.replaceAll(/<[^>]*>/gu, "")).toBe("FEV1 1,25 l, Quotient 0,45, Version 1.25");
});
