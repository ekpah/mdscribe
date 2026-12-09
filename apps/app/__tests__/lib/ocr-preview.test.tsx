import { expect, test } from "bun:test";
import { execPath } from "node:process";

import { renderToStaticMarkup } from "react-dom/server";

import {
	OcrImagePreview,
	OcrTextPreview,
} from "@/app/_components/input-context/inputs/document/ocr-preview";
import { formatOcrTextForPrompt } from "@/lib/ocr-prompt-text";

test("OCR preview preserves merged cells without trusting model HTML attributes", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview
			text={
				'<html><body><table onclick="alert(1)" style="display:none"><tr><td colspan="4" rowspan="2">bei Bedarf<br>1–2 Hübe</td><td>Max. 8 Hübe/Tag</td></tr></table><script>alert(1)</script><img src="https://tracker.invalid" onerror="alert(1)"><svg onload="alert(1)"></svg><iframe srcdoc="unsafe"></iframe><p>FEV1 &lt; 2 l</p></body></html>'
			}
		/>,
	);
	expect(html).toContain('<td colSpan="4" rowSpan="2">bei Bedarf<br/>1–2 Hübe</td>');
	expect(html).toContain("Max. 8 Hübe/Tag");
	expect(html).toContain("FEV1 &lt; 2 l");
	// Unknown markup is shown as inert text, never as elements or attributes.
	expect(html).not.toMatch(/<(script|img|svg|iframe)|\s(on\w+|style|src|srcdoc)="/);
	expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
});

test("keeps text that only looks like markup, such as lab thresholds", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview text={"Troponin <Nachweisgrenze, CRP 3\nKOF 1,73 m<sup>2</sup>"} />,
	);
	expect(html).toContain("Troponin &lt;Nachweisgrenze, CRP 3<br/>KOF 1,73 m<sup>2</sup>");
});

test("OCR table values stay literal and render identically from raw OCR and agent context", () => {
	const values = [
		"<NWG",
		"<5 mg/l",
		"- 2",
		"---",
		"+ 3",
		"1. text",
		"2) text",
		"# Befund",
		"~~~",
		"[x] Ja",
		"[ ] Nein",
		"4,78",
		"5.12",
	];
	const source = `<table><tr><th>Parameter</th><th>Wert</th></tr>${values
		.map((value, index) => `<tr><td>Wert ${index + 1}</td><td>${value}</td></tr>`)
		.join("")}</table>`;
	const html = renderToStaticMarkup(<OcrTextPreview text={source} />);
	const formatted = formatOcrTextForPrompt(source);
	expect(renderToStaticMarkup(<OcrTextPreview text={formatted} />)).toBe(html);
	for (const value of values) {
		expect(html).toContain(`<td>${value.replaceAll("<", "&lt;")}</td>`);
	}
	expect(formatted).toContain("* 4,78\n");
	expect(formatted).toContain("* 5.12\n");
});

test("renders mixed Markdown and HTML tables through the inert allowlist", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview
			text={
				'# Befund\n\n**Dosis** und *Hinweis*\nZeile 2\n\n- Eins\n- Zwei\n\n| Labor | Wert |\n| --- | --- |\n| CRP | <5 |\n| Troponin | <NWG |\n\n<table><tr><td colspan="2" rowspan="2">Dose</td><td>1</td></tr><tr><td>0</td></tr></table>\n\n`code`'
			}
		/>,
	);
	expect(html).toContain("<h1>Befund</h1><p>");
	expect(html).toContain("<strong>Dosis</strong> und <em>Hinweis</em><br/>Zeile 2");
	expect(html).toContain("<ul><li>Eins</li><li>Zwei</li></ul>");
	expect(html).toContain("<td>&lt;5</td>");
	expect(html).toContain("<td>&lt;NWG</td>");
	expect(html).toContain('<td colSpan="2" rowSpan="2">Dose</td>');
	expect(html).toContain("<code>code</code>");
});

test("Markdown URLs and template tags never become active elements", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview
			text={
				'[safe label](https://tracker.invalid) [bad](javascript:alert%281%29) ![image](https://tracker.invalid/pixel)\n\n{% if $secret %}{{ secret }}{% /if %}\n\n<a href="javascript:alert(1)">HTML link</a><img src=x onerror=alert(1)><p style="color:red" onclick="alert(1)">Text</p>'
			}
		/>,
	);
	expect(html).toContain("safe label");
	expect(html).toContain("bad");
	expect(html).toContain("{% if $secret %}{{ secret }}{% /if %}");
	expect(html).not.toMatch(/<(a|img|script|iframe|svg)\b|\s(href|src|style|on\w+)="/);
	expect(html).toContain("<p>Text</p>");
});

test("Markdown task lists preserve selection markers without creating form controls", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview text={"- [x] Asthma\n- [ ] COPD\n- [?] unklar\n\n[x] Ja  [ ] Nein"} />,
	);
	expect(html).toContain("<li>[x] Asthma</li>");
	expect(html).toContain("<li>[ ] COPD</li>");
	expect(html).toContain("<li>[?] unklar</li>");
	expect(html).toContain("[x] Ja  [ ] Nein");
	expect(html).not.toContain("<input");
});

test("only retains integer cell spans from 1 through 1000", () => {
	const text =
		'<table><tr><td colspan="1000" rowspan="1">ok</td><td colspan="1001" rowspan="0">large</td><td colspan="-2" rowspan="1.5">invalid</td></tr></table>';
	const html = renderToStaticMarkup(<OcrTextPreview text={text} />);
	expect(html).toContain('<td colSpan="1000">ok</td>');
	expect(html).toContain("<td>large</td><td>invalid</td>");
});

test("OCR header and body spans stay in one row group so browsers cannot shift columns", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview
			text={
				'<table>\n<tr><th rowspan="2">Parameter</th><th colspan="2">Ruhe</th></tr><tr><th>vor</th><th>nach</th></tr><tr><td rowspan="2">Dose</td><td>1</td><td>2</td></tr><tr><td>0</td><td></td></tr>\n</table>'
			}
		/>,
	);
	expect(html).toContain(
		'<tbody><tr><th rowSpan="2">Parameter</th><th colSpan="2">Ruhe</th></tr><tr><td>vor</td><td>nach</td></tr><tr><td rowSpan="2">Dose</td><td>1</td><td>2</td></tr><tr><td>0</td><td></td></tr></tbody>',
	);
});

test("native Markdoc OCR tables keep empty cells and captions, but never execute template tags", () => {
	const html = renderToStaticMarkup(
		<OcrTextPreview
			text={`Nach Belastung

{% table %}
* Parameter
* Wert
---
* PAP
* 52 / 26 (36)
---
* {% info "secret" /%} [x] <5
* &nbsp;
---
* [label](https://tracker.invalid){% colspan=2 %}
---
* ![image](https://tracker.invalid/pixel)
* {% if $secret %}nicht auswerten{% /if %}
{% /table %}`}
		/>,
	);
	expect(html).toContain("Nach Belastung");
	expect(html).toContain("<td>PAP</td><td>52 / 26 (36)</td>");
	expect(html).toContain("{% info &quot;secret&quot; /%} [x] &lt;5");
	expect(html).toContain('<td colSpan="2">label</td>');
	expect(html).toContain("{% if $secret %}nicht auswerten{% /if %}");
	expect(html).not.toMatch(/<(a|img|input|script)\b|\s(href|src|on\w+)=/);
});

const page = {
	blocks: [{ bbox: { height: 19, width: 41, x: 23, y: 71 }, text: "<script>dose</script>" }],
	height: 800,
	width: 600,
};
const render = (props: Partial<Parameters<typeof OcrImagePreview>[0]>) =>
	renderToStaticMarkup(
		<OcrImagePreview
			alt="Vorschau"
			page={page}
			previewUrl="blob:original"
			showRegions
			viewRotation={0}
			{...props}
		/>,
	);
const box = /<rect[^>]*height="19"[^>]*width="41"[^>]*x="23"[^>]*y="71"/;

test("draws boxes in the page frame over the image, and can hide them", () => {
	const html = render({});
	expect(html).toContain('viewBox="0 0 600 800"');
	expect(html).toContain('<image height="800" href="blob:original" width="600"');
	expect(html).toMatch(box);
	expect(html).toContain("&lt;script&gt;dose&lt;/script&gt;");
	expect(render({ showRegions: false })).not.toContain("<rect");
});

test.each([
	[90, "0 0 800 600", "translate(800 0) rotate(90)"],
	[180, "0 0 600 800", "translate(600 800) rotate(180)"],
	[270, "0 0 800 600", "translate(0 600) rotate(270)"],
] as const)(
	"turns image and boxes together when the user rotates the view by %d degrees",
	(viewRotation, viewBox, transform) => {
		const html = render({ viewRotation });
		expect(html).toContain(`viewBox="${viewBox}"`);
		expect(html).toContain(`<g transform="${transform}"><image`);
		expect(html).toMatch(box);
	},
);

test("generation OCR replaces existing preview text and boxes without clearing unmatched files", async () => {
	// Isolate hook dependencies so these mocks cannot affect other app tests.
	const process = Bun.spawn(
		[
			execPath,
			"--eval",
			`
			import assert from "node:assert/strict";
			import { mock } from "bun:test";
			import * as React from "react";
			import { renderToStaticMarkup } from "react-dom/server";
			let files;
			let stateIndex = 0;
			mock.module("react", () => ({
				...React,
				useCallback: callback => callback,
				useEffect: () => {},
				useRef: current => ({ current }),
				useState: initial => {
					const index = stateIndex++;
					return [initial, next => { if (index === 1) files = next; }];
				},
			}));
			mock.module("@/app/_components/inputs/audio-submission", () => ({
				blobToBase64: async () => "",
			}));
			mock.module("@/lib/orpc", () => ({ orpc: {} }));
			mock.module("sonner", () => ({ toast: {} }));
			// Signed out: the input context keeps nothing in IndexedDB.
			mock.module("@/lib/auth-client", () => ({ useSession: () => ({ data: null }) }));
			const { useInputContextState } = await import("./app/_components/input-context/use-input-context-state.ts");
			const { OcrTextPreview, OcrImagePreview } = await import("./app/_components/input-context/inputs/document/ocr-preview.tsx");
			const controller = useInputContextState();
			const previous = { backend: "llm", text: "5 mg", pages: [{ pageNumber: 1, width: 600, height: 800, blocks: [] }] };
			const uploaded = ["first", "second", "third"].map(id => ({
				id, file: new File([id], id + ".png", { type: "image/png" }),
				ocrResult: previous, ocrStatus: "complete",
			}));
			controller.setContextFiles(uploaded);
			const current = {
				backend: "llm", text: "10 mg", pages: [{
					pageNumber: 1, width: 800, height: 600,
					blocks: [{ text: "10 mg", bbox: { x: 77, y: 29, width: 41, height: 19 } }],
				}],
			};
			const blank = { backend: "llm", text: "", pages: [] };
			controller.setContextFileOcrResults([current, blank]);
			assert.deepEqual(files[0].ocrResult, current);
			assert.deepEqual(files[1].ocrResult, blank);
			assert.equal(files[2], uploaded[2]);
			const textHtml = renderToStaticMarkup(React.createElement(OcrTextPreview, { text: files[0].ocrResult.text }));
			assert.ok(textHtml.includes("10 mg") && !textHtml.includes("5 mg"));
			const imageHtml = renderToStaticMarkup(React.createElement(OcrImagePreview, {
				alt: "Preview", page: files[0].ocrResult.pages[0], previewUrl: "blob:original",
				showRegions: true, viewRotation: 0,
			}));
			assert.ok(imageHtml.includes('viewBox="0 0 800 600"'));
			assert.ok(imageHtml.includes('x="77"') && imageHtml.includes('y="29"'));
			console.log("Generation OCR preview refresh: OK");
			`,
		],
		{ stderr: "pipe", stdout: "pipe" },
	);
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(process.stdout).text(),
		new Response(process.stderr).text(),
		process.exited,
	]);
	expect({ exitCode, stderr }).toMatchObject({ exitCode: 0 });
	expect(stdout).toContain("Generation OCR preview refresh: OK");
});

test("submission starts missing OCR, awaits running requests and reuses completed results", async () => {
	const child = Bun.spawn(
		[
			execPath,
			"--eval",
			`
			import assert from "node:assert/strict";
			import { mock } from "bun:test";
			import * as React from "react";
			let stateIndex, refIndex, effects;
			const states = [], refs = [], calls = [];
			let native = false;
			let configured = true, documentModel = "document-v1", encodes = 0;
			let policyAvailable = false;
			let releaseOcr, failOcr = false;
			let pendingOcr = new Promise(resolve => { releaseOcr = resolve; });
			mock.module("react", () => ({
				...React,
				useCallback: fn => fn,
				useEffect: fn => effects.push(fn),
				useRef: value => refs[refIndex++] ??= {current:value},
				useState: value => {
					const index = stateIndex++;
					states[index] ??= value;
					return [states[index], next => states[index] = typeof next === "function" ? next(states[index]) : next];
				},
			}));
			mock.module("@/app/_components/inputs/audio-submission", () => ({
				blobToBase64: async file => { encodes++; return Buffer.from(await file.arrayBuffer()).toString("base64"); },
			}));
			mock.module("sonner", () => ({toast:{error:message=>{throw Error(message)}}}));
			mock.module("@/lib/auth-client", () => ({ useSession: () => ({ data: null }) }));
			mock.module("@/lib/orpc", () => ({orpc:{scribe:{
				documentInputPolicy:{call:async()=>{
					if (!policyAvailable) throw Error("UNAUTHORIZED");
					return {ocrConfigured:configured,supportsDocuments:native,agentSupportsDocuments:native};
				}},
				extractContextFile:{call:async({file})=>{
					calls.push(file.name);
					if (file.name === "scan.jpg") assert.equal(file.data,Buffer.from("rotated image").toString("base64"));
					await pendingOcr;
					if (failOcr) throw Error("OCR unavailable");
					return {result:{backend:"llm",text:documentModel+" "+file.name,pages:[{pageNumber:1,width:600,height:800,blocks:[{text:"confirmed",bbox:{x:17,y:39,width:83,height:21}}]}]}};
				}},
			}}}));
			const {useInputContextState} = await import("./app/_components/input-context/use-input-context-state.ts");
			const render = () => {
				stateIndex = refIndex = 0; effects = [];
				const controller = useInputContextState();
				for (const effect of effects) effect();
				return controller;
			};
			let controller = render();
			// Public template pages mount this hook without a session or any uploaded files.
			await new Promise(resolve => setTimeout(resolve,0));
			assert.deepEqual(await controller.prepareSubmission(),{audioFiles:[],contextFiles:[],preparedContextFiles:[],textContext:{}});
			controller.setTextContext({notes:"Only text"});
			controller = render();
			await new Promise(resolve => setTimeout(resolve,0));
			assert.deepEqual((await controller.prepareSubmission()).textContext,{notes:"Only text"});
			policyAvailable = true;
			const image = new File(["image"], "scan.png", {type:"image/png"});
			// Safari can invalidate a picked file later; OCR must read an early copy.
			let invalidated = false;
			const readImage = image.arrayBuffer.bind(image);
			image.arrayBuffer = async () => {
				if (invalidated) throw new DOMException("The I/O read operation failed.","NotReadableError");
				return readImage();
			};
			assert.equal(controller.addContextFiles([image]),true);
			for (let attempt = 0; attempt < 50 && render().contextFiles[0].file === image; attempt++) {
				await new Promise(resolve => setTimeout(resolve,1));
			}
			invalidated = true;
			controller = render();
			assert.equal(controller.ocrConfigured,true);
			assert.equal(controller.contextFiles[0].ocrStatus,"awaiting-alignment");
			assert.notEqual(controller.contextFiles[0].file,image);
			assert.deepEqual(calls,[]);
			// Submitting an image whose OCR was not started runs OCR first and waits for it.
			// A selected document model takes precedence over native vision.
			native = true;
			let settled = false;
			const queued = controller.prepareSubmission().then(value => { settled = true; return value; });
			await new Promise(resolve => setTimeout(resolve,0));
			controller = render();
			assert.deepEqual(calls,["scan.png"]);
			assert.equal(controller.hasPendingOcr,true);
			assert.equal(settled,false);
			const alsoQueued = controller.prepareSubmission();
			releaseOcr();
			await queued;
			await alsoQueued;
			await new Promise(resolve => setTimeout(resolve,0));
			controller = render();
			assert.equal(controller.hasPendingOcr,false);
			const submission = await controller.prepareSubmission();
			assert.equal(submission.contextFiles[0].kind,"ocr");
			assert.ok(!("data" in submission.contextFiles[0]));
			assert.equal(submission.contextFiles[0].id,controller.contextFiles[0].id);
			assert.deepEqual(Object.keys(submission.contextFiles[0]).sort(),["id","kind","name","ocrResult"]);
			assert.deepEqual(submission.contextFiles[0].ocrResult.pages[0].blocks[0].bbox,{x:17,y:39,width:83,height:21});
			assert.equal(encodes,1);
			await controller.prepareSubmission();
			assert.equal(encodes,1);
			controller = render();
			assert.deepEqual(calls,["scan.png"]);
			assert.equal(controller.contextFiles[0].ocrResult.text,"document-v1 scan.png");
			assert.equal(controller.contextFiles[0].ocrStatus,"complete");
			// Neither elapsed time nor an OCR model change reuploads or retranscribes a completed document.
			const now = Date.now;
			try {
				Date.now = () => now() + 24 * 60 * 60_000;
				assert.deepEqual(await controller.prepareSubmission(),submission);
			} finally { Date.now = now; }
			documentModel = "document-v2";
			assert.deepEqual(await controller.prepareSubmission(),submission);
			assert.equal(calls.length,1);
			assert.equal(encodes,1);
			// An explicit retry still runs OCR with the new model and updates the submitted result.
			controller.retryContextFileOcr(controller.contextFiles[0].id);
			controller = render();
			await new Promise(resolve => setTimeout(resolve,0));
			controller = render();
			const retried = await controller.prepareSubmission();
			assert.equal(retried.contextFiles[0].ocrResult.text,"document-v2 scan.png");
			assert.equal(calls.length,2);
			assert.equal(encodes,2);
			// The remaining checks reuse the original file object.
			invalidated = false;
			// Every missing document starts even while a PDF request is running.
			pendingOcr = new Promise(resolve => { releaseOcr = resolve; });
			controller.setContextFiles([{id:"raw",file:image},{id:"second",file:new File(["second"],"second.png",{type:"image/png"})}]);
			controller = render();
			controller.addContextFiles([new File(["pdf"],"letter.pdf",{type:"application/pdf"})]);
			controller = render();
			assert.equal(controller.hasPendingOcr,true);
			const preparingMultiple = controller.prepareSubmission();
			await new Promise(resolve => setTimeout(resolve,0));
			assert.deepEqual(calls.slice(2).sort(),["letter.pdf","scan.png","second.png"]);
			releaseOcr();
			const multiple = await preparingMultiple;
			assert.equal(multiple.contextFiles.length,3);
			assert.deepEqual(calls.slice(2).sort(),["letter.pdf","scan.png","second.png"]);
			failOcr = true;
			controller.setContextFiles([{id:"failure",file:image}]);
			controller = render();
			await assert.rejects(controller.prepareSubmission(),/scan.png.*erneut versuchen/);
			assert.equal(render().contextFiles[0].ocrStatus,"error");
			await assert.rejects(controller.prepareSubmission(),/erneut versuchen/);
			assert.equal(calls.length,6);
			failOcr = false;
			controller.retryContextFileOcr("failure");
			controller = render();
			await controller.prepareSubmission();
			assert.equal(calls.length,7);
			// Without a document model, no OCR occurs and native vision gets original bytes.
			configured = false;
			controller.setContextFiles([{id:"no-ocr",file:image}]);
			controller = render();
			const raw = (await controller.prepareSubmission()).contextFiles[0];
			assert.equal(raw.data,Buffer.from("image").toString("base64"));
			assert.ok(!("ocrResult" in raw) && !("ocrResultToken" in raw));
			const cached = {backend:"llm",text:"native transcription"};
			controller.setContextFileOcrResults([cached],[raw.id]);
			controller = render();
			const secondNative = (await controller.prepareSubmission()).contextFiles[0];
			assert.equal(secondNative.id,raw.id);
			assert.equal(secondNative.data,raw.data);
			assert.deepEqual(secondNative.ocrResult,cached);
			// Late results for a replaced/rotated file must not poison the new file's cache.
			controller.setContextFiles([{id:"replacement",file:image}]);
			controller.setContextFileOcrResults([{backend:"llm",text:"stale"}],[raw.id]);
			controller = render();
			assert.ok(!("ocrResult" in (await controller.prepareSubmission()).contextFiles[0]));
			assert.equal(calls.length,7);
			native = false;
			await assert.rejects(controller.prepareSubmission(),/Vision-fähiges/);
			// Preview-only alignment must materialize through the existing canvas
			// conversion, and citations must retain those exact bytes and new ID.
			const transforms = [];
			globalThis.createImageBitmap = async (file, options) => {
				assert.equal(await file.text(),"image");
				assert.equal(options.imageOrientation,"from-image");
				return {width:600,height:800,close(){}};
			};
			globalThis.OffscreenCanvas = class {
				constructor(width,height) { this.width=width; this.height=height; }
				getContext() { return {
					translate:(...args)=>transforms.push(args),
					rotate:angle=>transforms.push(angle),
					drawImage:(bitmap,...args)=>transforms.push(args),
				}; }
				async convertToBlob(options) {
					assert.equal(this.width,800); assert.equal(this.height,600);
					assert.equal(options.type,"image/jpeg");
					return new Blob(["rotated image"],{type:options.type});
				}
			};
			configured = true;
			pendingOcr = new Promise(resolve => { releaseOcr = resolve; });
			controller.setContextFiles([{id:"preview",file:image,viewRotation:90,ocrStatus:"complete",ocrResult:submission.contextFiles[0].ocrResult}]);
			controller = render();
			const captured = controller.contextFiles;
			const alignedPromise = controller.prepareSubmission();
			// A file added even before the policy await resolves is excluded.
			controller.addContextFiles([new File(["later"],"later.png",{type:"image/png"})]);
			await new Promise(resolve => setTimeout(resolve,0));
			assert.equal(calls.at(-1),"scan.jpg");
			controller.addContextFiles([new File(["during"],"during-ocr.png",{type:"image/png"})]);
			releaseOcr();
			const aligned = await alignedPromise;
			assert.equal(aligned.contextFiles.length,1);
			assert.equal(captured[0].id,"preview");
			assert.notEqual(aligned.contextFiles[0].id,"preview");
			const citationFiles = new Map(aligned.preparedContextFiles.map(({id,file})=>[id,file]));
			const citationFile = citationFiles.get(aligned.contextFiles[0].id);
			assert.equal(await citationFile.text(),"rotated image");
			assert.equal(citationFile,render().contextFiles[0].file);
			assert.equal(citationFile.type,"image/jpeg");
			assert.deepEqual(transforms,[[800,0],Math.PI/2,[0,0,600,800]]);
			assert.equal(render().contextFiles[1].ocrStatus,"awaiting-alignment");
			assert.equal(aligned.contextFiles[0].ocrResult.text,"document-v2 scan.jpg");
			// Native-document submission also uses materialized preview orientation.
			configured = false; native = true;
			controller.setContextFiles([{id:"native-preview",file:image,viewRotation:90}]);
			const nativeAligned = await controller.prepareSubmission();
			assert.equal(nativeAligned.contextFiles[0].data,Buffer.from("rotated image").toString("base64"));
			assert.equal(nativeAligned.preparedContextFiles[0].id,nativeAligned.contextFiles[0].id);
			console.log("Automatic submission OCR: OK");
			`,
		],
		{ cwd: `${import.meta.dir}/../..`, stderr: "pipe", stdout: "pipe" },
	);
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	expect({ exitCode, stderr }).toMatchObject({ exitCode: 0 });
	expect(stdout).toContain("Automatic submission OCR: OK");
});
