import { z } from "zod";

import type { OcrServiceProvider, ServiceConnection } from "@/providers/types";

const ocrBoxSchema = z
	.array(z.number().nonnegative())
	.length(4)
	.refine(([left, top, right, bottom]) => right > left && bottom > top, "Invalid OCR box");

/** LiteParse HTTP: pixel XYXY, not page-point XYWH. */
const ocrHttpResponseSchema = z.object({
	results: z.array(
		z.object({
			bbox: ocrBoxSchema,
			confidence: z.number().min(0).max(1),
			text: z.string(),
		}),
	),
	/** Legacy services may report zero; automatic page correction is unsupported. */
	rotation: z.literal(0).optional(),
	/** Native Markdown/HTML. Absent only for legacy line-only OCR servers. */
	text: z.string().optional(),
});

type OcrHttpResponse = z.infer<typeof ocrHttpResponseSchema>;

const validateOcrResponseBounds = (response: OcrHttpResponse, width: number, height: number) => {
	if (response.results.some(({ bbox }) => bbox[2] > width || bbox[3] > height)) {
		throw new Error("OCR boxes exceed the page image");
	}
	return response;
};

const postPage = (
	{ apiKey, baseUrl }: ServiceConnection,
	image: Blob,
	filename: string,
	signal: AbortSignal,
) => {
	const body = new FormData();
	body.append("file", image, filename);
	body.append("language", "de");
	return fetch(baseUrl, {
		body,
		headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
		method: "POST",
		// Never forward page images and the bearer token to a redirect target.
		redirect: "error",
		signal,
	});
};

/** Probes the actual OCR contract with a synthetic blank 64x64 PNG; there is no /models. */
const check = async (connection: ServiceConnection) => {
	const image = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQAAAACCEkxzAAAAEklEQVQoz2P4DwUMo4xRBukMAOPT/hB1CzVqAAAAAElFTkSuQmCC",
		"base64",
	);
	const response = await postPage(
		connection,
		new Blob([image], { type: "image/png" }),
		"check.png",
		AbortSignal.timeout(15_000),
	);
	if (!response.ok) {
		throw new Error(`OCR check failed: HTTP ${response.status}`);
	}
	const result = ocrHttpResponseSchema.safeParse(await response.json());
	if (!result.success) {
		throw new Error("Endpoint does not implement the LiteParse OCR protocol");
	}
	validateOcrResponseBounds(result.data, 64, 64);
};

/**
 * Self-hosted OCR services implementing the LiteParse HTTP protocol, such as
 * `services/dotsocr`. Native document markup is kept independently of the
 * line-level citation geometry.
 */
export const ocrHttpProvider: OcrServiceProvider = {
	apiKey: { required: false },
	baseUrl: {
		label: "OCR-Endpunkt",
		normalize: (value) => {
			const url = new URL(value.trim());
			if (
				!["http:", "https:"].includes(url.protocol) ||
				url.username ||
				url.password ||
				url.search ||
				url.hash
			) {
				throw new Error("Ungültiger OCR-Endpunkt");
			}
			return url.href;
		},
		placeholder: "http://localhost:8000/ocr",
	},
	check,
	createOcrAdapter: (connection) => ({
		backend: "ocr-http",
		kind: "page",
		recognizePage: async ({ image, imageHeight, imageWidth, page }, signal) => {
			const response = await postPage(
				connection,
				new Blob([new Uint8Array(image)], { type: "image/jpeg" }),
				"page.jpg",
				signal
					? AbortSignal.any([signal, AbortSignal.timeout(120_000)])
					: AbortSignal.timeout(120_000),
			)
				.then(async (res) => {
					if (!res.ok) {
						throw new Error(`HTTP ${res.status}`);
					}
					return validateOcrResponseBounds(
						ocrHttpResponseSchema.parse(await res.json()),
						imageWidth,
						imageHeight,
					);
				})
				.catch((error: unknown) => {
					signal?.throwIfAborted();
					// Log only the failure type: response bodies may contain document text.
					console.warn("OCR service request failed", {
						name: error instanceof Error ? error.name : "UnknownError",
						reason:
							error instanceof Error && error.message.startsWith("HTTP ")
								? error.message
								: undefined,
					});
					throw new Error("Die OCR-Service-Anfrage ist fehlgeschlagen.");
				});
			// Pixel boxes refer to the supplied image; map them into the page frame.
			return {
				page: {
					blocks: response.results.map(({ bbox: [left, top, right, bottom], text }) => ({
						bbox: {
							height: ((bottom - top) * page.height) / imageHeight,
							width: ((right - left) * page.width) / imageWidth,
							x: (left * page.width) / imageWidth,
							y: (top * page.height) / imageHeight,
						},
						text,
					})),
					height: page.height,
					pageNumber: page.pageNum,
					width: page.width,
				},
				// No fake table reconstruction for legacy line-only endpoints.
				text: response.text ?? response.results.map((line) => line.text).join("\n"),
			};
		},
	}),
	description: "OCR HTTP (selbst gehostet)",
	kind: "ocr",
	label: "OCR HTTP",
	model: { displayName: "OCR HTTP", id: "ocr" },
	protocol: "ocr-http",
};
