// Browser-only regression suite (uses the real DOMParser, no DOM mock).
// bun build __tests__/editor-roundtrip.browser.ts --target browser --outfile /tmp/markdoc-roundtrip.js
// agent-browser open about:blank && agent-browser eval --stdin < /tmp/markdoc-roundtrip.js
import Markdoc from "@markdoc/markdoc";
import type { Config } from "@markdoc/markdoc";

import { htmlToMarkdoc, renderTipTapHTML } from "../editor";
import { markdocConfig } from "../markdoc-config";
import { validateMarkdocTemplate } from "../parse/validate-markdoc-template";

const equal = (actual: string, expected: string): void => {
	if (actual !== expected) {
		throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
	}
};

const normalize = (html: string): string => {
	const doc = new DOMParser().parseFromString(html, "text/html");
	return (doc.querySelector("article") ?? doc.body).innerHTML;
};

const staysStableForThreeCycles = (fragment: string): void => {
	let html = fragment;
	for (let cycle = 0; cycle < 3; cycle++) {
		html = renderTipTapHTML(htmlToMarkdoc(html));
		equal(normalize(html), normalize(fragment));
	}
};

const fragments = [
	"<p>first<br>second</p>",
	"<p>first</p><p></p><p>second</p>",
	"<p></p><p>first</p><p></p>",
	"<p></p><p></p><p></p>",
	"<p></p>",
	"<p></p><p>first</p><p></p><p></p><p>last</p><p></p>",
	"<p><strong>first</strong><br><em>second</em></p>",
	"<blockquote><p>first<br>second</p><p></p></blockquote>",
	"<ul><li>first<br>second</li></ul>",
	'<h2>Heading</h2><Details open="false"><p>Text</p></Details>',
	"<p>non-breaking space</p>",
	"<p><strong>first</strong> <em>second</em></p>",
];

for (const fragment of fragments) {
	staysStableForThreeCycles(fragment);
}

// TipTap wraps list items in paragraphs; nested lists must stay in their item.
const nestedList =
	"<ol><li><strong>first</strong><ul><li>nested<br>line</li><li>other</li></ul></li><li>second<ol><li>deep</li></ol></li></ol>";
staysStableForThreeCycles(nestedList);
equal(
	normalize(
		renderTipTapHTML(
			htmlToMarkdoc(
				"<ol><li><p><strong>first</strong></p><ul><li><p>nested<br>line</p></li><li><p>other</p></li></ul></li><li><p>second</p><ol><li><p>deep</p></li></ol></li></ol>",
			),
		),
	),
	normalize(nestedList),
);

equal(normalize(renderTipTapHTML("first\nsecond")), "<p>first<br>second</p>");

// Adjacent editor lines are one paragraph; one empty line is a paragraph break
// and shows as one empty line again; longer runs stay explicit lines.
equal(htmlToMarkdoc("<p>first</p><p>second</p>"), "first  \nsecond\n\n");
equal(htmlToMarkdoc("<p>first<br><br>second</p>"), "first\n\nsecond\n\n");
equal(htmlToMarkdoc("<p>A</p><p></p><p></p><p>B</p>"), "A\n\n&nbsp;\n\n&nbsp;\n\nB\n\n");
equal(normalize(renderTipTapHTML("first\n\nsecond")), "<p>first</p><p></p><p>second</p>");
equal(
	normalize(renderTipTapHTML(htmlToMarkdoc('<p><br class="ProseMirror-trailingBreak"></p>'))),
	"<p></p>",
);

for (const tag of ["calc", "score"]) {
	const source = `{% ${tag} primary="result" formula="1" label="06/26" description=${JSON.stringify('A "quoted" result')} source="Observation.value" round=false %}{% /${tag} %}`;
	const first = renderTipTapHTML(source);
	const reopened = renderTipTapHTML(htmlToMarkdoc(first));
	equal(reopened, first);
	const calc = new DOMParser().parseFromString(reopened, "text/html").querySelector("calc");
	equal(calc?.getAttribute("description") ?? "", 'A "quoted" result');
	equal(calc?.getAttribute("source") ?? "", "Observation.value");
	equal(calc?.getAttribute("label") ?? "", "06/26");
}

equal(
	htmlToMarkdoc(renderTipTapHTML('{% info "fev1" label="FEV1" type="number" /%}')).trim(),
	'{% info "fev1" label="FEV1" type="number" /%}',
);
equal(
	htmlToMarkdoc(
		renderTipTapHTML(
			'{% switch "who_fk" label="WHO-Funktionsklasse" %}{% case "I" %}I{% /case %}{% /switch %}',
		),
	).trim(),
	'{% switch "who_fk" label="WHO-Funktionsklasse" %}{% case "I" %}I{% /case %}{% /switch %}',
);

equal(
	htmlToMarkdoc('<Details summary="Laborwerte" open="true"><p>Text</p></Details>'),
	'{% details summary="Laborwerte" open=true %}\nText\n\n{% /details %}\n\n',
);
equal(
	htmlToMarkdoc('<Details open="false"><p>Text</p></Details>'),
	"{% details %}\nText\n\n{% /details %}\n\n",
);
equal(
	htmlToMarkdoc('<h2>Heading</h2><Details open="false"><p>Text</p></Details>'),
	"## Heading\n{% details %}\nText\n\n{% /details %}\n\n",
);
// A host's own tag round-trips through its renderer, also inside a switch case.
const hostConfig: Config = {
	...markdocConfig,
	tags: { ...markdocConfig.tags, badge: { children: ["inline", "text"], render: "Badge" } },
};
const renderers = {
	badge: (_element: Element, innerContent: string) => `{% badge %}${innerContent}{% /badge %}`,
};
for (const source of [
	"Vorher {% badge %}neu{% /badge %} Nachher\n\n",
	'{% switch "s" %}{% case "a" %}A {% badge %}neu{% /badge %}{% /case %}{% /switch %}\n\n',
]) {
	equal(htmlToMarkdoc(renderTipTapHTML(source, { config: hostConfig }), { renderers }), source);
}
// The renderers hold for their own call only.
equal(
	htmlToMarkdoc(
		renderTipTapHTML("Vorher {% badge %}neu{% /badge %} Nachher", { config: hostConfig }),
	),
	"Vorher neu Nachher\n\n",
);
const detailsInCase = htmlToMarkdoc(
	'<Switch primary="s"><Case primary="a"><p>Intro</p><Details summary="More"><p>Text</p></Details></Case><Case primary="b">B</Case></Switch>',
);
equal(
	detailsInCase,
	'{% switch "s" %}\n{% case "a" %}\nIntro\n{% details summary="More" %}\nText\n\n{% /details %}\n{% /case %}\n{% case "b" %}B{% /case %}\n{% /switch %}',
);
const parsedDetailsInCase = new DOMParser()
	.parseFromString(renderTipTapHTML(detailsInCase), "text/html")
	.querySelector("details");
equal(parsedDetailsInCase?.getAttribute("summary") ?? "", "More");
equal(parsedDetailsInCase?.textContent?.trim() ?? "", "Text");

for (const source of [
	'{% details summary="Laborwerte" %}\nText\n{% /details %}',
	"{% details %}\nText\n{% /details %}",
	'{% details summary="Laborwerte" open=true %}\nFirst\n\n- eins\n- zwei\n{% /details %}',
	'{% details summary="Vorbefunde" %}\nAuswärtig.\n\n{% details summary="Radiologie" %}\nRöntgen.\n{% /details %}\n{% /details %}',
	'Vorher\n{% details summary="A" %}\nText\n{% /details %}\nNachher',
	'Vorher\n\n{% details summary="A" %}\nText\n{% /details %}\n\nNachher',
	'{% details summary="A" %}\na\n{% /details %}\n{% details summary="B" %}\nb\n{% /details %}\n\n&nbsp;\n\nNachher',
]) {
	const first = renderTipTapHTML(source);
	const reopened = renderTipTapHTML(htmlToMarkdoc(first));
	equal(reopened, first);
	const details = new DOMParser().parseFromString(reopened, "text/html").querySelector("details");
	equal(details?.getAttribute("open") ?? "false", source.includes("open=true") ? "true" : "false");
	if (source.includes('summary="Laborwerte"')) {
		equal(details?.getAttribute("summary") ?? "", "Laborwerte");
	}
}

// A one-line list stays in its sentence, spaces included; a bulleted one keeps its block form.
for (const source of [
	'Abgetragen wurden {% list "polypen" label="Polyp" join=", " %}{% info "groesse" type="number" unit="mm" /%} mm im {% info "lage" type="string" /%}{% /list %} ohne Komplikationen.\n\n',
	'**Aufenthalte:**\n{% list "aufenthalte" label="Aufenthalt" %}\n- {% info "von" type="date" /%}: {% info "grund" type="string" /%}\n{% /list %}\n\n',
]) {
	equal(htmlToMarkdoc(renderTipTapHTML(source)), source);
}
// The editor keeps the entry format as encoded HTML.
equal(
	htmlToMarkdoc(
		`<p>Vorher <List primary="p" data-content="${encodeURIComponent('<p><Info primary="g"></Info> mm, </p>')}"></List>Nachher</p>`,
	),
	'Vorher {% list "p" %}{% info "g" /%} mm, {% /list %}Nachher\n\n',
);
equal(
	htmlToMarkdoc(
		`<p><strong>A:</strong></p><p><List primary="a" data-content="${encodeURIComponent('<ul><li><p><Info primary="von"></Info></p></li></ul>')}"></List></p><p>Danach</p>`,
	),
	'**A:**\n{% list "a" %}\n- {% info "von" /%}\n{% /list %}\nDanach\n\n',
);

// Line flow: a section written against its neighbours stays flush; an empty
// editor line next to it is the blank source line that keeps the paragraph gap.
equal(
	htmlToMarkdoc(
		'<p>01/24 Erstdiagnose</p><Details summary="02/24 Chemo"><p>Zyklus 1</p></Details><Details summary="03/24 OP"><p>OP</p></Details><p>04/24 Staging</p><p></p><Details summary="05/24"><p>x</p></Details><p></p><p><strong>Nebendiagnosen:</strong></p>',
	),
	'01/24 Erstdiagnose\n{% details summary="02/24 Chemo" %}\nZyklus 1\n\n{% /details %}\n{% details summary="03/24 OP" %}\nOP\n\n{% /details %}\n04/24 Staging\n\n{% details summary="05/24" %}\nx\n\n{% /details %}\n\n**Nebendiagnosen:**\n\n',
);
equal(
	normalize(renderTipTapHTML(htmlToMarkdoc("<p>A</p><p></p><p></p><Details><p>x</p></Details>"))),
	'<p>A</p><p></p><p></p><details open="false"><p>x</p></details>',
);

// Empty editor lines around sections are lossless at document boundaries,
// beside non-line-flow blocks, in runs, and inside nested section content.
for (const fragment of [
	'<p></p><Details open="false"><p>x</p></Details>',
	'<Details open="false"><p>x</p></Details><p></p>',
	'<h2>Heading</h2><p></p><Details open="false"><p>x</p></Details>',
	'<Details open="false"><p>x</p></Details><p></p><h2>Heading</h2>',
	'<Details open="false" summary="A"><p>a</p></Details><p></p><p></p><Details open="false" summary="B"><p>b</p></Details>',
	'<Details open="false" summary="Outer"><p></p><Details open="false" summary="Inner"><p>x</p></Details><p></p></Details>',
]) {
	staysStableForThreeCycles(fragment);
}

const encodedCaseContent = encodeURIComponent(
	'<p>Before</p><p></p><Details summary="Nested"><p>x</p></Details><p></p><p>After</p>',
);
const caseSource = htmlToMarkdoc(
	`<Switch primary="choice"><Case primary="yes" data-content="${encodedCaseContent}"></Case></Switch>`,
);
let reopenedCase = renderTipTapHTML(caseSource);
for (let cycle = 0; cycle < 3; cycle++) {
	const caseElement = new DOMParser()
		.parseFromString(reopenedCase, "text/html")
		.querySelector("case");
	equal(
		normalize(caseElement?.innerHTML ?? ""),
		'<p>Before</p><p></p><details open="false" summary="Nested"><p>x</p></details><p></p><p>After</p>',
	);
	reopenedCase = renderTipTapHTML(htmlToMarkdoc(reopenedCase));
}

const tableShape = (html: string): string => {
	const table = new DOMParser().parseFromString(html, "text/html").querySelector("table");
	if (!table) {
		throw new Error("Table was lost");
	}
	return JSON.stringify(
		[...table.rows].map((row) =>
			[...row.cells].map((cell) => {
				const content =
					cell.children.length === 1 && cell.firstElementChild?.tagName === "P"
						? cell.firstElementChild.innerHTML
						: cell.innerHTML;
				return {
					colspan: cell.colSpan,
					content: content.replaceAll("&nbsp;", "").trim(),
					header: cell.tagName === "TH",
					rowspan: cell.rowSpan,
				};
			}),
		),
	);
};

const tableFragments = [
	'<table><tr><th><p>A</p></th><th><p>B</p></th><th><p>C</p></th></tr><tr><td rowspan="2"><p>Group</p></td><td><p>17</p></td><td><p>23</p></td></tr><tr><td><p>41</p></td><td><p>59</p></td></tr><tr><td colspan="3"><p>Total</p></td></tr></table>',
	"<table><tr><td><p>No header</p></td><td><p></p></td></tr></table>",
	'<table><tr><th colspan="2"><p>Heading</p></th></tr><tr><td colspan="2"><p><strong>Assessment</strong><br>Stable.<br></p></td></tr><tr><td><p>After</p></td><td><p>97</p></td></tr></table>',
];

for (const fragment of tableFragments) {
	let html = fragment;
	for (let cycle = 0; cycle < 3; cycle += 1) {
		const source = htmlToMarkdoc(html);
		if (!source.includes("{% table")) {
			throw new Error("Expected native Markdoc table syntax");
		}
		if (source.includes("layout=")) {
			throw new Error("Tables must not require custom layout metadata");
		}
		equal(JSON.stringify(validateMarkdocTemplate(source)), "[]");
		const ast = Markdoc.parse(source);
		equal(JSON.stringify(Markdoc.validate(ast)), "[]");
		equal(tableShape(Markdoc.renderers.html(Markdoc.transform(ast))), tableShape(fragment));
		html = renderTipTapHTML(source);
		equal(tableShape(html), tableShape(fragment));
	}
}

const ordinaryTable = htmlToMarkdoc(tableFragments[0]);
if (ordinaryTable.includes("layout=")) {
	throw new Error("Ordinary native spans should not need layout metadata");
}
if (!ordinaryTable.includes("rowspan=2") || !ordinaryTable.includes("colspan=3")) {
	throw new Error("Native cell span annotations were lost");
}

const tagTable = renderTipTapHTML(
	'{% table %}\n* Parameter\n* Wert\n---\n* Puls\n* {% info "Puls" type="number" /%}\n{% /table %}',
);
equal(renderTipTapHTML(htmlToMarkdoc(tagTable)), tagTable);
const nestedTableCase = htmlToMarkdoc(
	`<Switch primary="choice"><Case primary="yes" data-content="${encodeURIComponent(tagTable)}"></Case></Switch>`,
);
if (!renderTipTapHTML(nestedTableCase).includes("<table>")) {
	throw new Error("Table in switch case was lost");
}

const conditionTableSource = htmlToMarkdoc(
	renderTipTapHTML(
		`{% condition "gewicht" %}\n{% case gt=100 %}\n${htmlToMarkdoc(tagTable).trim()}\n{% /case %}\n{% case default=true %}normal{% /case %}\n{% /condition %}`,
	),
);
if (validateMarkdocTemplate(conditionTableSource).length > 0) {
	throw new Error(`Table in condition case became invalid: ${conditionTableSource}`);
}
if (!renderTipTapHTML(conditionTableSource).includes("<table>")) {
	throw new Error("Table in condition case was lost");
}
equal(htmlToMarkdoc(renderTipTapHTML(conditionTableSource)), conditionTableSource);

// A multi-excerpt cite survives save/reopen as a native Markdoc array, with
// quotes, line breaks and the single-excerpt form of older content intact.
const multiCite = `{% cite citations=[{source: "mdscribe://input/befunde", quote: "Kalium \\"3,4\\"\\nmmol/l"}, {source: "mdscribe://file/lab"}] %}Kalium{% /cite %} und {% cite source="mdscribe://input/notes" quote="alt" %}alt{% /cite %}`;
const savedCite = htmlToMarkdoc(renderTipTapHTML(multiCite)).trim();
equal(savedCite, multiCite);
equal(htmlToMarkdoc(renderTipTapHTML(savedCite)).trim(), multiCite);
if (validateMarkdocTemplate(savedCite).length > 0) {
	throw new Error(`Saved cite became invalid: ${savedCite}`);
}

document.body.textContent = `Editor roundtrips and ${tableFragments.length * 3} table save/reopen cycles passed`;
