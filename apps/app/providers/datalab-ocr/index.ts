import { setTimeout as sleep } from "node:timers/promises";

import { parse } from "@markdoc/markdoc";
import sharp from "sharp";
import { z } from "zod";

import { visibleText } from "@/features/citation-engine/passages";
import { formatOcrTextForPrompt } from "@/lib/ocr-prompt-text";
import type { OcrBlock, OcrPage, OcrResult } from "@/lib/ocr-types";
import { normalizeProviderBaseUrl } from "@/lib/openai-compatible";
import type { OcrServiceProvider, ServiceConnection } from "@/providers/types";

/** Long PDFs take minutes in Datalab's queue; one deadline covers submit, polling and download. */
const DEADLINE_MS = 300_000;
const FIRST_POLL_MS = 500;
const MAX_POLL_MS = 5000;
const MAX_INPUT_PIXELS = 50_000_000;

const rectSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
/** Flat top-level blocks in reading order, the same ones Datalab builds its page Markdown from. */
const chunksSchema = z.object({
	blocks: z.array(
		z.object({
			bbox: rectSchema,
			block_type: z.string(),
			markdown: z.string().nullish(),
			page: z.number().int().nonnegative(),
		}),
	),
	page_info: z.record(z.string(), z.object({ bbox: rectSchema })),
});
const resultSchema = z.object({
	chunks: z.unknown().optional(),
	error: z.string().nullish(),
	metadata: z
		.object({ failed_pages: z.array(z.number()).nullish() })
		.passthrough()
		.nullish(),
	page_count: z.number().int().nonnegative().nullish(),
	result_url: z.string().nullish(),
	status: z.string(),
	success: z.boolean().nullish(),
});

/**
 * Box text is the block's Markdown read the way citations read the page text,
 * so a citation quote always lies literally inside the boxes it came from.
 */
const boxText = (markdown: string) =>
	visibleText(parse(formatOcrTextForPrompt(markdown)))
		.replaceAll(/\s+/g, " ")
		.trim();

/** Scales a page and its boxes into the frame the app shows, such as EXIF-corrected image pixels. */
const scalePage = (page: OcrPage, width: number, height: number): OcrPage => {
	const sx = width / page.width;
	const sy = height / page.height;
	return {
		...page,
		blocks: page.blocks.map(({ bbox, ...block }) => ({
			...block,
			bbox: { height: bbox.height * sy, width: bbox.width * sx, x: bbox.x * sx, y: bbox.y * sy },
		})),
		height,
		width,
	};
};

const parseResult = (result: z.infer<typeof resultSchema>): OcrResult => {
	if (result.metadata?.failed_pages?.length) {
		throw new Error("Incomplete Datalab OCR response");
	}
	let { chunks } = result;
	try {
		chunks = typeof chunks === "string" ? JSON.parse(chunks) : chunks;
	} catch {
		// Parser errors can include fragments of the document.
		throw new Error("Invalid Datalab OCR response");
	}
	const parsed = chunksSchema.safeParse(chunks);
	if (!parsed.success) {
		throw new Error("Invalid Datalab OCR response");
	}
	const { blocks, page_info: pageInfo } = parsed.data;
	const pages = Object.entries(pageInfo)
		.map(([key, { bbox }]): OcrPage & { text: string } => {
			// Page keys are the 0-based page index of the original document.
			const index = Number(key);
			const [left, top, width, height] = bbox;
			if (
				!Number.isInteger(index) ||
				index < 0 ||
				left !== 0 ||
				top !== 0 ||
				width <= 0 ||
				height <= 0
			) {
				throw new Error("Invalid Datalab OCR response");
			}
			const content = blocks.flatMap((block) => {
				const markdown = block.markdown?.trim();
				return block.page === index && markdown ? [{ ...block, markdown }] : [];
			});
			return {
				blocks: content.flatMap(({ bbox: [x0, y0, x1, y1], block_type, markdown }): OcrBlock[] => {
					const text = boxText(markdown);
					// A box outside the page cannot be shown; its text stays in the page text.
					return text && x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height && x1 > x0 && y1 > y0
						? [{ bbox: { height: y1 - y0, width: x1 - x0, x: x0, y: y0 }, text, type: block_type }]
						: [];
				}),
				height,
				pageNumber: index + 1,
				text: content.map(({ markdown }) => markdown).join("\n\n"),
				width,
			};
		})
		.toSorted((left, right) => left.pageNumber - right.pageNumber);
	if (
		pages.length === 0 ||
		(typeof result.page_count === "number" && result.page_count !== pages.length) ||
		blocks.some(({ page }) => !Object.hasOwn(pageInfo, String(page)))
	) {
		throw new Error("Incomplete Datalab OCR response");
	}
	return {
		backend: "datalab-ocr",
		pages: pages.map(({ text: _text, ...page }) => page),
		// The page Markdown Datalab returns is exactly these block Markdowns joined.
		text: pages.map(({ text }) => text).join("\n\f\n"),
		usage: { pages: pages.length },
	};
};

const ensureOk = (response: Response) => {
	// Do not echo provider bodies: they can contain document content.
	if (response.status === 429) {
		throw new Error(
			"Datalab hat die Anfrage wegen eines Anbieterlimits abgelehnt (HTTP 429). Bitte später erneut versuchen.",
		);
	}
	if (!response.ok) {
		throw new Error(`Datalab OCR failed: HTTP ${response.status}`);
	}
};
const readJson = async (response: Response): Promise<unknown> => {
	try {
		return await response.json();
	} catch {
		// JSON parser errors can include fragments of the document response.
		throw new Error("Invalid Datalab OCR response");
	}
};

const recognizeDocument = async (
	data: Buffer,
	mimeType: string,
	{ apiKey, baseUrl }: ServiceConnection,
	callerSignal?: AbortSignal,
): Promise<OcrResult> => {
	if (!apiKey) {
		throw new Error("Datalab API key is missing");
	}
	if (mimeType !== "application/pdf" && !mimeType.startsWith("image/")) {
		throw new Error("Datalab OCR requires a PDF or image");
	}
	const signal = callerSignal
		? AbortSignal.any([callerSignal, AbortSignal.timeout(DEADLINE_MS)])
		: AbortSignal.timeout(DEADLINE_MS);
	const base = baseUrl.replace(/\/+$/, "");
	const headers = { "X-API-Key": apiKey };
	// Never forward the API key or document to a redirect target.
	const request = (url: string, init?: RequestInit) =>
		fetch(url, { headers, redirect: "error", signal, ...init });
	// Datalab reads PNG, JPEG and WebP only and may ignore EXIF rotation, so
	// images are sent upright in the same pixel frame the page renderer uses.
	const image =
		mimeType === "application/pdf"
			? undefined
			: await sharp(data, { limitInputPixels: MAX_INPUT_PIXELS })
					.autoOrient()
					.flatten({ background: "white" })
					.jpeg({ quality: 95 })
					.toBuffer({ resolveWithObject: true });
	signal.throwIfAborted();
	const form = new FormData();
	form.append(
		"file",
		image
			? new Blob([new Uint8Array(image.data)], { type: "image/jpeg" })
			: new Blob([new Uint8Array(data)], { type: mimeType }),
		image ? "document.jpg" : "document.pdf",
	);
	form.append("output_format", "chunks");
	form.append("include_markdown_in_chunks", "true");
	form.append("mode", "balanced");
	// Medical documents: keep typos, abbreviations and number formats as printed.
	form.append("exact_transcription", "true");
	form.append("disable_image_extraction", "true");
	form.append("disable_image_captions", "true");
	const submitted = await request(`${base}/convert`, { body: form, method: "POST" });
	ensureOk(submitted);
	const submission = z
		.object({ request_id: z.string().regex(/^[\w-]+$/), success: z.literal(true) })
		.safeParse(await readJson(submitted));
	if (!submission.success) {
		throw new Error("Datalab OCR request was rejected");
	}
	// Poll our own configured endpoint, not the provider-supplied check URL.
	const resultPath = `${base}/convert/${submission.data.request_id}`;
	try {
		for (let delay = FIRST_POLL_MS; ; delay = Math.min(delay * 1.5, MAX_POLL_MS)) {
			await sleep(delay, undefined, { signal });
			const polled = await request(resultPath);
			ensureOk(polled);
			const status = resultSchema.safeParse(await readJson(polled));
			if (!status.success) {
				throw new Error("Invalid Datalab OCR response");
			}
			if (status.data.success === false || status.data.status === "failed") {
				throw new Error("Datalab OCR failed");
			}
			if (status.data.status !== "complete") {
				continue;
			}
			let result = status.data;
			if (result.result_url) {
				// EU processing returns content only behind a signed URL; it needs no API key.
				const url = new URL(result.result_url);
				if (url.protocol !== "https:") {
					throw new Error("Invalid Datalab OCR response");
				}
				const downloaded = await fetch(url, { redirect: "follow", signal });
				ensureOk(downloaded);
				const body = resultSchema.partial({ status: true }).safeParse(await readJson(downloaded));
				if (!body.success) {
					throw new Error("Invalid Datalab OCR response");
				}
				result = { ...result, ...body.data, status: "complete" };
			}
			const parsed = parseResult(result);
			return image
				? {
						...parsed,
						pages: parsed.pages?.map((page) =>
							scalePage(page, image.info.width, image.info.height),
						),
					}
				: parsed;
		}
	} finally {
		// Datalab keeps results for a day; patient documents should not wait that long.
		void fetch(`${base}/results/${submission.data.request_id}`, {
			headers,
			method: "DELETE",
			redirect: "error",
			signal: AbortSignal.timeout(15_000),
		}).catch(() => null);
	}
};

/** Datalab (hosted Marker) converts whole PDFs and images natively, so pages are not pre-rendered. */
export const datalabOcrProvider: OcrServiceProvider = {
	apiKey: { required: true },
	baseUrl: {
		// The bare datalab.to host redirects, which keyed requests refuse to follow.
		default: "https://www.datalab.to/api/v1",
		normalize: (url) => normalizeProviderBaseUrl(url).replace(/\/+$/u, ""),
		placeholder: "https://www.datalab.to/api/v1",
	},
	/** `user_health` checks the API key without starting a billed conversion. */
	check: async ({ apiKey, baseUrl }) => {
		if (!apiKey?.trim()) {
			throw new Error("Datalab benötigt einen API-Key");
		}
		const response = await fetch(`${baseUrl}/user_health`, {
			headers: { "X-API-Key": apiKey },
			redirect: "error",
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) {
			throw new Error(`Datalab-Prüfung fehlgeschlagen: HTTP ${response.status}`);
		}
	},
	createOcrAdapter: (connection) => ({
		kind: "document",
		recognizeDocument: (data, mimeType, signal) =>
			recognizeDocument(data, mimeType, connection, signal),
	}),
	description: "Datalab OCR (Marker, Dokumenten-API)",
	kind: "ocr",
	label: "Datalab OCR",
	model: { displayName: "Datalab Convert (balanced)", id: "datalab-balanced" },
	protocol: "datalab-ocr",
	seed: (read) => {
		const apiKey = read("DATALAB_API_KEY");
		return apiKey ? { apiKey, name: "Datalab OCR" } : null;
	},
};
