import { z } from "zod";

import type { OcrPage, OcrResult } from "@/lib/ocr-types";
import type { OcrAdapter } from "@/orpc/scribe/ocr/adapter";
import { createLlmOcrAdapter } from "@/orpc/scribe/ocr/adapters/llm";
import type { LlmOcrUsageCallback } from "@/orpc/scribe/ocr/adapters/llm";
import { renderPageImages } from "@/orpc/scribe/ocr/render";
import { isOcrServiceSelection } from "@/orpc/scribe/providers";
import type { ResolvedOcrSelection } from "@/orpc/scribe/providers";
import { getServiceProvider } from "@/providers";

/** Validate submitted OCR context structurally, not as proof of provider provenance. */
export const ocrResultSchema: z.ZodType<OcrResult> = z.object({
	// Results come from the client: only engines this app offers are accepted.
	backend: z
		.string()
		.refine((backend) => backend === "llm" || getServiceProvider(backend)?.kind === "ocr"),
	pages: z
		.array(
			z.object({
				blocks: z.array(
					z.object({
						bbox: z.object({
							height: z.number().positive(),
							width: z.number().positive(),
							x: z.number().nonnegative(),
							y: z.number().nonnegative(),
						}),
						text: z.string(),
						type: z.string().optional(),
					}),
				),
				height: z.number().positive(),
				pageNumber: z.number().int().positive(),
				width: z.number().positive(),
			}),
		)
		.optional(),
	text: z.string(),
	usage: z.object({ pages: z.number().int().nonnegative() }).optional(),
});

/** Selects the OCR engine for the configured document model. */
const createOcrAdapter = ({
	modelSelection,
	onModelUsage,
	userId,
	zdr,
}: {
	modelSelection: ResolvedOcrSelection;
	onModelUsage?: LlmOcrUsageCallback;
	userId: string;
	zdr?: boolean;
}): OcrAdapter => {
	if (isOcrServiceSelection(modelSelection)) {
		// Dedicated OCR services bring their own adapter; vision LLMs share the LLM adapter.
		const { apiKey, endpoint, options, providerProtocol } = modelSelection.model;
		const service = getServiceProvider(providerProtocol);
		if (service?.kind !== "ocr") {
			throw new Error("Der OCR-Dienst ist nicht verfügbar.");
		}
		return service.createOcrAdapter({ apiKey, baseUrl: endpoint, options });
	}
	return createLlmOcrAdapter({ modelSelection, onModelUsage, userId, zdr });
};

/**
 * The OCR entry point: takes a PDF or image and returns its text (Markdown with
 * HTML tables) plus optional citation boxes. Callers never depend on which
 * engine produced the result.
 */
export const extractOcrDocument = async ({
	data,
	mimeType,
	signal,
	...adapterInput
}: {
	data: Buffer;
	mimeType: string;
	signal?: AbortSignal;
	modelSelection: ResolvedOcrSelection;
	/** Called once per vision-model request so callers can log token usage. */
	onModelUsage?: LlmOcrUsageCallback;
	userId: string;
	zdr?: boolean;
}): Promise<OcrResult> => {
	signal?.throwIfAborted();
	const adapter = createOcrAdapter(adapterInput);
	if (adapter.kind === "document") {
		return adapter.recognizeDocument(data, mimeType, signal);
	}
	const pages: OcrPage[] = [];
	const texts: string[] = [];
	try {
		// Sequential: bounds memory and provider concurrency for long PDFs.
		for await (const pageImage of renderPageImages(data, mimeType, signal)) {
			signal?.throwIfAborted();
			const result = await adapter.recognizePage(pageImage, signal);
			signal?.throwIfAborted();
			texts.push(result.text);
			if (result.page) {
				pages.push(result.page);
			}
		}
	} finally {
		adapter.close?.();
	}
	const text = texts.join("\n\f\n");
	return {
		backend: adapter.backend,
		// Citation geometry is all-or-nothing per document.
		...(pages.length === texts.length ? { pages } : {}),
		text: text.trim() ? text : "",
	};
};
