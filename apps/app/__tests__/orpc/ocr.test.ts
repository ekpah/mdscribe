import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { ParsedPage } from "@llamaindex/liteparse";
import { eq, usageEvent } from "@repo/database";

import { aiMockState, ocrMockState } from "@/__tests__/preload";
import { createTestUser, startTestServer } from "@/__tests__/setup";
import { AI_SCRIBE_OCR_EVENT_NAME } from "@/lib/usage-event-names";
import {
	extractContextFiles,
	extractContextFileText,
} from "@/orpc/scribe/handlers/context-file-input";
import { extractOcrDocument } from "@/orpc/scribe/ocr";
import type {
	ResolvedDefaultModelSelection,
	ResolvedOcrServiceSelection,
} from "@/orpc/scribe/providers";
import { ocrHttpProvider } from "@/providers/ocr-http";

const modelSelection: ResolvedDefaultModelSelection = {
	defaultTemperature: null,
	model: {
		credentialSource: "operator",
		isOpenRouter: false,
		model: "test-ocr",
		modelName: "test-ocr",
		openRouterRoutingMode: "default",
		providerId: "test",
		providerProtocol: "openai-compatible",
		supportedParameters: [],
		supportsReasoning: false,
	},
	reasoningEffort: "none",
	slot: "file-image",
};

const input = {
	data: Buffer.from("private-file-bytes"),
	mimeType: "application/pdf",
	modelSelection,
	userId: "test",
};

const httpSelection: ResolvedOcrServiceSelection = {
	kind: "ocr-service",
	model: {
		apiKey: "private-token",
		credentialSource: "operator",
		endpoint: "http://test-ocr:8829/ocr",
		modelName: "Test OCR/ocr",
		options: {},
		providerId: "test-ocr",
		providerProtocol: "ocr-http",
	},
	slot: "file-image",
};

const nativePage = (pageNum: number, text: string): ParsedPage => ({
	height: 800,
	markdown: text,
	pageNum,
	text,
	textItems: [{ height: 15, text, width: 100, x: 10, y: 20 }],
	width: 600,
});

const useNativePages = () => {
	ocrMockState.result = {
		pageErrors: [],
		pages: [nativePage(1, "Befund A"), nativePage(2, "Befund B")],
		text: "Befund A\n\nBefund B",
		totalPages: 2,
	};
	return ocrMockState.result;
};

const reset = () => {
	ocrMockState.closed = 0;
	delete ocrMockState.config;
	delete ocrMockState.error;
	delete ocrMockState.result;
	delete aiMockState.lastGenerateTextOptions;
	delete aiMockState.nextGenerateTextText;
	delete aiMockState.nextOcrOutput;
	delete aiMockState.nextOcrOutputs;
};
let endpoint: ReturnType<typeof Bun.serve>;
let requests: Request[];
let nativeText: string | undefined;
beforeEach(() => {
	reset();
	requests = [];
	nativeText = undefined;
	endpoint = Bun.serve({
		fetch(request) {
			requests.push(request.clone());
			const text = requests.length % 2 ? "Befund A" : "Befund B";
			return Response.json({
				results: [{ bbox: [1, 2, 11, 4], confidence: 0.9, text }],
				text: nativeText ?? text,
			});
		},
		hostname: "127.0.0.1",
		port: 0,
	});
	httpSelection.model.endpoint = `${endpoint.url}ocr`;
});
afterEach(() => {
	endpoint.stop(true);
	reset();
});

describe("OCR module", () => {
	test("cancels an in-flight OCR request without starting more pages or files", async () => {
		useNativePages();
		const controller = new AbortController();
		const reason = new Error("OCR cancelled by caller");
		const response = Promise.withResolvers<Response>();
		let calls = 0;
		const service = Bun.serve({
			fetch() {
				calls += 1;
				controller.abort(reason);
				return response.promise;
			},
			hostname: "127.0.0.1",
			port: 0,
		});
		try {
			const pending = extractContextFiles({
				contextFiles: ["first", "second"].map((id) => ({
					data: input.data.toString("base64"),
					id,
					mimeType: input.mimeType,
					name: `${id}.pdf`,
					size: input.data.length,
				})),
				modelSelection: {
					...httpSelection,
					model: { ...httpSelection.model, endpoint: `${service.url}ocr` },
				},
				signal: controller.signal,
				userId: "test",
			});
			await expect(pending).rejects.toBe(reason);
			expect(calls).toBe(1);
			expect(ocrMockState.closed).toBe(1);
		} finally {
			controller.abort();
			response.resolve(new Response(null, { status: 503 }));
			service.stop(true);
		}
	});

	test.each([undefined, 0, 90, 180, 270])(
		"HTTP boxes use the supplied frame and reject automatic correction (rotation=%s)",
		async (rotation) => {
			const service = Bun.serve({
				fetch: () =>
					Response.json({
						results: [{ bbox: [10, 100, 30, 150], confidence: 1, text: "dose" }],
						rotation,
						text: "dose",
					}),
				hostname: "127.0.0.1",
				port: 0,
			});
			try {
				const adapter = ocrHttpProvider.createOcrAdapter({
					apiKey: httpSelection.model.apiKey,
					baseUrl: `${service.url}ocr`,
					options: {},
				});
				if (adapter.kind !== "page") {
					throw new Error("expected a page adapter");
				}
				const recognize = () =>
					adapter.recognizePage({
						image: Buffer.from("raster"),
						imageHeight: 160,
						imageWidth: 80,
						page: { height: 800, pageNum: 1, width: 600 },
					});
				if (rotation) {
					await expect(recognize()).rejects.toThrow("OCR-Service-Anfrage ist fehlgeschlagen");
					return;
				}
				const result = await recognize();
				expect(result.page).toEqual({
					blocks: [{ bbox: { height: 250, width: 150, x: 75, y: 500 }, text: "dose" }],
					height: 800,
					pageNumber: 1,
					width: 600,
				});
			} finally {
				service.stop(true);
			}
		},
	);

	test("preserves native HTTP HTML and empty cells instead of line reflow", async () => {
		nativeText =
			'<table><tr><td rowspan="2">A</td><td></td><td colspan="4">bei Bedarf</td></tr></table>';
		const result = await extractOcrDocument({ ...input, modelSelection: httpSelection });
		expect(result.text).toBe(nativeText);
		expect(result.pages?.[0].blocks[0].text).toBe("Befund A");
		nativeText = "";
		const empty = await extractOcrDocument({ ...input, modelSelection: httpSelection });
		expect(empty.text).toBe("");
	});

	test("returns text without geometry in one call without requesting orientation", async () => {
		aiMockState.nextOcrOutputs = [
			{
				blocks: [{ box_2d: [100, 200, 300, 500], text: "cell" }],
				text: "upright",
			},
		];
		const usages: string[] = [];
		const result = await extractOcrDocument({
			...input,
			onModelUsage: ({ text }) => usages.push(text),
		});
		expect(usages).toHaveLength(1);
		expect(result.text).toBe("upright");
		expect(result.pages).toBeUndefined();
		const request = aiMockState.lastGenerateTextOptions as { messages: { content: unknown }[] };
		expect(request.messages[0].content).toContain(
			"Do not detect, infer or correct its orientation",
		);
		expect(ocrMockState.closed).toBe(1);
	});

	test("normalizes HTTP OCR geometry without calling an LLM", async () => {
		useNativePages();
		delete aiMockState.lastGenerateTextOptions;
		const result = await extractOcrDocument({ ...input, modelSelection: httpSelection });
		expect(result.text).toBe("Befund A\n\f\nBefund B");
		expect(result.pages?.map((page) => page.pageNumber)).toEqual([1, 2]);
		expect(result.pages?.[0]).toEqual({
			blocks: [{ bbox: { height: 25, width: 93.75, x: 9.375, y: 25 }, text: "Befund A" }],
			height: 800,
			pageNumber: 1,
			width: 600,
		});
		expect(ocrMockState.config).toMatchObject({
			ocrEnabled: false,
		});
		expect(aiMockState.lastGenerateTextOptions).toBeUndefined();
		expect(ocrMockState.closed).toBe(1);
	});

	test("calls the selected vision model directly for transcription only", async () => {
		aiMockState.nextGenerateTextText = "  LLM OCR text  ";
		const result = await extractOcrDocument({ ...input, zdr: true });
		expect(result).toMatchObject({ backend: "llm", text: "  LLM OCR text  " });
		expect(result.pages).toBeUndefined();
		const request = aiMockState.lastGenerateTextOptions as {
			messages: { role: string; content: unknown }[];
			output: unknown;
		};
		expect(request.messages).toHaveLength(2);
		expect(request.messages[0].content).toContain("Do not return citation blocks");
		expect(request.output).toBeDefined();
		expect(JSON.stringify(request)).not.toContain("private-file-bytes");
		expect(ocrMockState.closed).toBe(1);
	});

	test.each([
		"| Side | Selected |\n| --- | --- |\n| Left | [x] |\n| Right | [ ] |",
		"Nach Belastung\n\n{% table %}\n* Parameter{% rowspan=2 %}\n* Messung{% colspan=2 %}\n---\n* vor O²\n* mit O²\n---\n* PAP mmHg\n* 52 / 26 (36)\n*\n{% /table %}",
	])(
		"preserves document table markup instead of reconstructing it from citation boxes",
		async (text) => {
			aiMockState.nextGenerateTextText = text;
			const result = await extractOcrDocument(input);
			expect(result.text).toBe(text);
			expect(ocrMockState.config?.ocrEnabled).toBe(false);
		},
	);

	test("does not expose malformed provider content in validation errors", async () => {
		aiMockState.nextOcrOutput = { text: { private: "private medical content" } };
		await expect(extractOcrDocument(input)).rejects.toThrow("ungültiges Ergebnis");
		expect(ocrMockState.closed).toBe(1);
	});

	test("transcribes every page, preserving original page boundaries without geometry", async () => {
		ocrMockState.result = {
			pageErrors: [],
			pages: [
				{ ...nativePage(3, "Native text must not skip OCR"), height: 800, width: 600 },
				{ ...nativePage(7, ""), height: 400, textItems: [], width: 1000 },
			],
			text: "Native text must not skip OCR",
			totalPages: 2,
		};
		aiMockState.nextOcrOutputs = [
			{
				blocks: [{ box_2d: [31.25, 62.5, 156.25, 312.5], text: "First" }],
				text: "First",
			},
			{
				blocks: [{ box_2d: [250, 500, 312.5, 625], text: "Second" }],
				text: "Second",
			},
		];
		const result = await extractOcrDocument(input);
		expect(result.text).toBe("First\n\f\nSecond");
		expect(result.pages).toBeUndefined();
		expect(aiMockState.nextOcrOutputs).toBeUndefined();
	});

	test("passes the selected HTTP provider endpoint and bearer token directly to the service", async () => {
		useNativePages();
		const result = await extractOcrDocument({ ...input, modelSelection: httpSelection });
		expect(result.backend).toBe("ocr-http");
		expect(requests).toHaveLength(2);
		expect(requests[0].headers.get("authorization")).toBe("Bearer private-token");
		expect(requests[0].url).toBe(httpSelection.model.endpoint);
		expect(aiMockState.lastGenerateTextOptions).toBeUndefined();
		expect(JSON.stringify(result)).not.toContain("private-token");
	});

	test("closes the parser after errors and does not silently fall back", async () => {
		ocrMockState.error = new Error("invalid PDF");
		await expect(extractOcrDocument(input)).rejects.toThrow("invalid PDF");
		expect(ocrMockState.closed).toBe(1);
	});

	test("rejects partial parsing", async () => {
		useNativePages().totalPages = 3;
		await expect(extractOcrDocument(input)).rejects.toThrow("vollständig");
		expect(ocrMockState.closed).toBe(1);
	});
});

describe("Scribe OCR adapter", () => {
	test.each([false, true])(
		"logs geometry only without ZDR (zdr=%s), while supplying text-only document context",
		async (zdr) => {
			const server = await startTestServer(`ocr-geometry-${zdr}`);
			try {
				const { user } = await createTestUser(server.db);
				useNativePages();
				const text = await extractContextFileText({
					contextFiles: ["one.pdf", "two.pdf"].map((name) => ({
						data: input.data.toString("base64"),
						mimeType: "application/pdf",
						name,
						size: input.data.length,
					})),
					db: server.db,
					modelSelection: httpSelection,
					userId: user.id,
					zdr,
				});
				const documents = JSON.parse(text.split("\n")[1]);
				expect(
					documents.map((document: { index: number; name: string }) => ({
						index: document.index,
						name: document.name,
					})),
				).toEqual([
					{ index: 1, name: "one.pdf" },
					{ index: 2, name: "two.pdf" },
				]);
				for (const document of documents) {
					expect(document.text).toBe("Befund A\n\f\nBefund B");
					expect(document).not.toHaveProperty("ocrResult");
				}
				expect(text).not.toContain("bbox");
				const events = await server.db
					.select()
					.from(usageEvent)
					.where(eq(usageEvent.name, AI_SCRIBE_OCR_EVENT_NAME));
				expect(events).toHaveLength(2);
				for (const event of events) {
					expect(event.model).toBe("Test OCR/ocr");
					expect(event.metadata).toMatchObject({ promptName: "ocr:document" });
					expect(event.inputTokens).toBeNull();
					expect(event.result).toBe(zdr ? "[zdr - content redacted]" : "Befund A\n\f\nBefund B");
					const metadata = event.metadata as Record<string, unknown>;
					if (zdr) {
						expect(metadata.ocr).toBeUndefined();
						expect(JSON.stringify(event)).not.toContain("Befund A");
						expect(JSON.stringify(event)).not.toMatch(/(?:one|two)\.pdf/u);
					} else {
						expect(JSON.stringify(event)).toMatch(/(?:one|two)\.pdf/u);
						expect(metadata.ocr).toMatchObject({
							coordinateSystem: "page-relative-top-left",
							pages: [{ pageNumber: 1 }, { pageNumber: 2 }],
						});
					}
					expect(JSON.stringify(event)).not.toContain(input.data.toString("base64"));
					expect(JSON.stringify(event)).not.toContain("private-file-bytes");
				}
				expect(
					events
						.map(
							(event) =>
								(event.inputData as { contextFiles: { index: number }[] }).contextFiles[0].index,
						)
						.toSorted(),
				).toEqual([1, 2]);
			} finally {
				await server.close();
			}
		},
	);
});
