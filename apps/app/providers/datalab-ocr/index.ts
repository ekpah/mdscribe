import { setTimeout as sleep } from "node:timers/promises";

import { parseDocument } from "htmlparser2";
import sharp from "sharp";
import { z } from "zod";

import type { OcrBlock, OcrPage, OcrResult } from "@/lib/ocr-types";
import { normalizeProviderBaseUrl } from "@/lib/openai-compatible";
import type { OcrServiceProvider, ServiceConnection } from "@/providers/types";

type Node = ReturnType<typeof parseDocument>["children"][number];

/** Long PDFs take minutes in Datalab's queue; one deadline covers submit, polling and download. */
const DEADLINE_MS = 300_000;
const FIRST_POLL_MS = 500;
const MAX_POLL_MS = 5000;
const MAX_INPUT_PIXELS = 50_000_000;

const pointSchema = z.tuple([z.number(), z.number()]);
interface JsonBlock {
	block_type: string;
	children?: JsonBlock[] | null;
	html?: string | null;
	id: string;
	polygon: [number, number][];
}
const blockSchema: z.ZodType<JsonBlock> = z.lazy(() =>
	z.object({
		block_type: z.string(),
		children: z.array(blockSchema).nullish(),
		html: z.string().nullish(),
		id: z.string(),
		polygon: z.array(pointSchema).min(1),
	}),
);
const resultSchema = z.object({
	error: z.string().nullish(),
	json: z.unknown().optional(),
	markdown: z.string().nullish(),
	metadata: z
		.object({ failed_pages: z.array(z.number()).nullish() })
		.passthrough()
		.nullish(),
	page_count: z.number().int().nonnegative().nullish(),
	result_url: z.string().nullish(),
	status: z.string(),
	success: z.boolean().nullish(),
});

const BLOCK_TAGS = new Set([
	"br",
	"div",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"li",
	"p",
	"td",
	"th",
	"tr",
]);

/** Block HTML to plain text for quote matching; cells and lines stay separated. */
const htmlText = (node: Node): string => {
	if (node.type === "text") {
		return node.data;
	}
	if (node.type !== "tag" || ["math", "script", "style"].includes(node.name)) {
		return "";
	}
	const inner = node.children.map(htmlText).join("");
	return BLOCK_TAGS.has(node.name) ? `${inner} ` : inner;
};

const boxOf = (polygon: [number, number][]) => {
	const xs = polygon.map(([x]) => x);
	const ys = polygon.map(([, y]) => y);
	return {
		bottom: Math.max(...ys),
		left: Math.min(...xs),
		right: Math.max(...xs),
		top: Math.min(...ys),
	};
};

/**
 * Leaf content blocks of a page. Group blocks (TableGroup, ListGroup, ...) only
 * hold `<content-ref>` placeholders, so their children carry the text.
 */
const pageBlocks = (blocks: JsonBlock[], width: number, height: number): OcrBlock[] =>
	blocks.flatMap((block): OcrBlock[] => {
		if (block.block_type.endsWith("Group")) {
			return pageBlocks(block.children ?? [], width, height);
		}
		const text = parseDocument(block.html ?? "")
			.children.map(htmlText)
			.join("")
			.replaceAll(/\s+/g, " ")
			.trim();
		const { bottom, left, right, top } = boxOf(block.polygon);
		if (
			!text ||
			left < 0 ||
			top < 0 ||
			right > width ||
			bottom > height ||
			right <= left ||
			bottom <= top
		) {
			return [];
		}
		return [
			{
				bbox: { height: bottom - top, width: right - left, x: left, y: top },
				text,
				type: block.block_type,
			},
		];
	});

/** Paginated Marker markdown starts each page with `{index}------…`; returns text by page index. */
const splitPages = (markdown: string): Map<number, string> => {
	const pages = new Map<number, string>();
	const markers = [...markdown.matchAll(/^\{(\d+)\}-{3,}[ \t]*$/gm)];
	if (markdown.slice(0, markers[0]?.index ?? markdown.length).trim()) {
		throw new Error("Incomplete Datalab OCR response");
	}
	for (const [index, marker] of markers.entries()) {
		const page = Number(marker[1]);
		if (pages.has(page)) {
			throw new Error("Invalid Datalab OCR response");
		}
		pages.set(
			page,
			markdown
				.slice(marker.index + marker[0].length, markers[index + 1]?.index ?? markdown.length)
				.trim(),
		);
	}
	return pages;
};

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
	let document = result.json;
	try {
		document = typeof document === "string" ? JSON.parse(document) : document;
	} catch {
		// Parser errors can include fragments of the document.
		throw new Error("Invalid Datalab OCR response");
	}
	const parsed = z.object({ children: z.array(blockSchema) }).safeParse(document);
	if (!parsed.success || typeof result.markdown !== "string") {
		throw new Error("Invalid Datalab OCR response");
	}
	const texts = splitPages(result.markdown);
	const pages: OcrPage[] = parsed.data.children
		.filter((block) => block.block_type === "Page")
		.map((page) => {
			// Block IDs keep the 0-based page index of the original document.
			const index = Number(/^\/page\/(\d+)\//.exec(page.id)?.[1]);
			const { bottom, left, right, top } = boxOf(page.polygon);
			if (!Number.isInteger(index) || left !== 0 || top !== 0 || right <= 0 || bottom <= 0) {
				throw new Error("Invalid Datalab OCR response");
			}
			return {
				blocks: pageBlocks(page.children ?? [], right, bottom),
				height: bottom,
				pageNumber: index + 1,
				width: right,
			};
		});
	if (
		pages.length === 0 ||
		pages.length !== texts.size ||
		(typeof result.page_count === "number" && result.page_count !== pages.length) ||
		pages.some(({ pageNumber }) => !texts.has(pageNumber - 1))
	) {
		throw new Error("Incomplete Datalab OCR response");
	}
	return {
		backend: "datalab-ocr",
		pages,
		text: pages.map(({ pageNumber }) => texts.get(pageNumber - 1)).join("\n\f\n"),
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
	form.append("output_format", "json,markdown");
	form.append("mode", "balanced");
	form.append("paginate", "true");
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
