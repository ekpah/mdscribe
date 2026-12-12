import type { PrivatemodeAI } from "privatemode-ai";
import { z } from "zod";

import type { OcrPage, OcrPageSource } from "@/lib/ocr-types";
import { normalizeProviderBaseUrl } from "@/lib/openai-compatible";
import type { OcrPageResult } from "@/orpc/scribe/ocr/adapter";
import type { OcrServiceProvider } from "@/providers/types";

const MODEL_ID = "deepseek-ocr-2";

/**
 * Also imported by the lazy-loading test, which runs in a subprocess.
 * @public
 */
export const createPrivatemodeOcrClient = async (
	apiKey: string | undefined,
	apiBaseURL: string,
) => {
	if (!apiKey) {
		throw new Error("Privatemode API key is required");
	}
	// Settings and other OCR engines must not eagerly load this optional SDK.
	const { PrivatemodeAI } = await import("privatemode-ai");
	return new PrivatemodeAI({
		apiBaseURL,
		apiKey,
		enableWasmLogging: false,
		openAIOptions: { maxRetries: 0, timeout: 120_000 },
	});
};

// DeepSeek-OCR-2 grounding uses XYXY on a 0..999 grid, not Gemini's YXYX/1000.
const boxesSchema = z
	.array(
		z
			.tuple([
				z.number().int().min(0).max(999),
				z.number().int().min(0).max(999),
				z.number().int().min(0).max(999),
				z.number().int().min(0).max(999),
			])
			.refine(([x1, y1, x2, y2]) => x2 > x1 && y2 > y1),
	)
	.max(5000);

export const parseDeepseekOcr = (raw: string, page: OcrPageSource): OcrPageResult => {
	const markers = [...raw.matchAll(/<\|ref\|>(.*?)<\|\/ref\|><\|det\|>(.*?)<\|\/det\|>/gs)];
	const text = raw
		.replaceAll(/<\|ref\|>.*?<\|\/ref\|><\|det\|>.*?<\|\/det\|>/gs, "")
		.replaceAll(/<\|(?:grounding|\/?ref|\/?det)\|>/g, "")
		.trim();
	const blocks: OcrPage["blocks"] = [];
	try {
		for (const [index, marker] of markers.entries()) {
			const content = raw
				.slice(marker.index + marker[0].length, markers[index + 1]?.index ?? raw.length)
				.trim();
			const boxes = boxesSchema.parse(JSON.parse(marker[2]));
			if (!content) {
				continue;
			}
			for (const [left, top, right, bottom] of boxes) {
				blocks.push({
					bbox: {
						height: ((bottom - top) * page.height) / 999,
						width: ((right - left) * page.width) / 999,
						x: (left * page.width) / 999,
						y: (top * page.height) / 999,
					},
					text: content,
					type: marker[1],
				});
			}
		}
	} catch {
		// Keep useful transcription, but never manufacture citation geometry.
		return { text };
	}
	return {
		text,
		...(blocks.length
			? {
					page: {
						blocks,
						height: page.height,
						pageNumber: page.pageNum,
						width: page.width,
					},
				}
			: {}),
	};
};

/** DeepSeek-OCR-2 through Privatemode's attested, end-to-end encrypted SDK. */
export const privatemodeOcrProvider: OcrServiceProvider = {
	apiKey: { required: true },
	baseUrl: {
		default: "https://api.privatemode.ai",
		normalize: normalizeProviderBaseUrl,
		placeholder: "https://api.privatemode.ai",
	},
	check: async ({ apiKey, baseUrl }) => {
		const client = await createPrivatemodeOcrClient(apiKey, baseUrl);
		try {
			const models = await client.models.list({ signal: AbortSignal.timeout(15_000) });
			if (!models.data.some(({ id }) => id === MODEL_ID)) {
				throw new Error("OCR model unavailable");
			}
		} catch {
			throw new Error("Privatemode-Prüfung fehlgeschlagen oder DeepSeek OCR 2 nicht verfügbar");
		} finally {
			client.close();
		}
	},
	createOcrAdapter: ({ apiKey, baseUrl }) => {
		// One client per document: each new client repeats the enclave attestation.
		let client: PrivatemodeAI | undefined;
		return {
			backend: "privatemode-ocr",
			close: () => client?.close(),
			kind: "page",
			recognizePage: async ({ image, page }, signal) => {
				client ??= await createPrivatemodeOcrClient(apiKey, baseUrl);
				signal?.throwIfAborted();
				let response: Awaited<ReturnType<PrivatemodeAI["chat"]["completions"]["create"]>>;
				try {
					// The official SDK attests and encrypts lazily. Never fall back to raw HTTP.
					response = await client.chat.completions.create(
						{
							messages: [
								{
									content: [
										{
											image_url: { url: `data:image/jpeg;base64,${image.toString("base64")}` },
											type: "image_url",
										},
										{ text: "<|grounding|>Convert the document to markdown.", type: "text" },
									],
									role: "user",
								},
							],
							model: MODEL_ID,
						},
						{
							signal: signal
								? AbortSignal.any([signal, AbortSignal.timeout(120_000)])
								: AbortSignal.timeout(120_000),
						},
					);
				} catch {
					signal?.throwIfAborted();
					throw new Error("Die Privatemode-OCR-Anfrage ist fehlgeschlagen.");
				}
				const [choice] = response.choices;
				if (typeof choice?.message.content !== "string" || choice.finish_reason !== "stop") {
					// DeepSeek OCR cannot read sideways pages and runs into its output limit.
					throw new Error(
						"Privatemode-OCR lieferte kein vollständiges Ergebnis. Ist die Seite gedreht? Bild drehen und erneut versuchen.",
					);
				}
				return parseDeepseekOcr(choice.message.content, page);
			},
		};
	},
	description: "Privatemode OCR (verschlüsselt, DeepSeek OCR 2)",
	kind: "ocr",
	label: "Privatemode OCR",
	model: { displayName: "DeepSeek OCR 2 (Privatemode)", id: MODEL_ID },
	protocol: "privatemode-ocr",
	seed: (read) => {
		const apiKey = read("PRIVATEMODE_API_KEY");
		return apiKey ? { apiKey, name: "Privatemode OCR" } : null;
	},
};
