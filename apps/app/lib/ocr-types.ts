import type { UIMessage } from "ai";

import type { ScribeCitation, ScribeCitationSource } from "@/features/response-citations/markup";

/** Manually aligned page frame supplied to adapters, independent of the renderer. */
export interface OcrPageSource {
	pageNum: number;
	width: number;
	height: number;
}

/** Adapter-normalized citation region, never provider-specific pixel coordinates. */
export interface OcrBlock {
	/** Page-relative coordinates: PDF points or image pixels, with top-left origin. */
	bbox: { height: number; width: number; x: number; y: number };
	text: string;
	type?: string;
}

export interface OcrPage {
	blocks: OcrBlock[];
	/** Dimensions and boxes describe the supplied, manually aligned page. */
	height: number;
	/** One-based page number in the original document. */
	pageNumber: number;
	width: number;
}

/**
 * Shared result for every OCR adapter. Preserve readable text/table markup
 * independently of citation geometry; consumers must not reflow text from boxes.
 * Adapters own provider response validation and coordinate normalization.
 */
export interface OcrResult {
	/** "llm" for vision models, otherwise the dedicated OCR service's protocol. */
	backend: string;
	/** Optional: a provider may produce useful text without reliable geometry. */
	pages?: OcrPage[];
	text: string;
	usage?: { pages: number };
}

/** Original bytes are used only for OCR upload or direct vision without a document model. */
export interface RawContextDocument {
	data: string;
	id?: string;
	kind?: "file";
	mimeType: string;
	name: string;
	/** Cached, user-provided transcription of these same immutable file bytes. */
	ocrResult?: OcrResult;
	size: number;
}

/** Generation receives user-provided transcription and geometry, never image bytes. */
export interface OcrContextDocument {
	id?: string;
	kind: "ocr";
	name: string;
	ocrResult: OcrResult;
}

export type ContextDocument = RawContextDocument | OcrContextDocument;

export type OcrUIMessage = UIMessage<
	unknown,
	{
		citation: ScribeCitation;
		"citation-sources": ScribeCitationSource[];
		"citation-status": "adding" | "complete" | "failed";
		"ocr-results": OcrResult[];
	}
>;
