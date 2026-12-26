import type { CitationRequest } from "markdoc-md/citations";

import type { ContextDocument, OcrResult } from "@/lib/ocr-types";
import type { TextInputId } from "@/orpc/scribe/prompts/template";
import type { AudioTranscriptDocument } from "@/plugins/audio/server";

/**
 * Model configuration for streaming responses
 */
export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface ModelConfig {
	maxTokens?: number;
	temperature?: number;
	thinking?: boolean;
	reasoningEffort?: ReasoningEffort;
}

/**
 * A recording sent to the audio plugin's prompted transcription engine.
 *
 * `data`/`mimeType` always describe the original browser recording. Optional
 * fallbacks are truthful transcodes that providers can choose when their chat
 * adapter does not accept the original format.
 */
export interface AudioFile {
	data: string;
	mimeType: string;
	wavFallback?: {
		data: string;
		mimeType: "audio/wav";
	};
}

/**
 * Submitted audio is always the audio plugin's transcript: drafting requests
 * never carry recordings.
 */
export type ScribeAudioInput = AudioTranscriptDocument;

/**
 * Generic file data for input autofill context.
 */
export type FillInputsContextFile = ContextDocument;

/**
 * Reusable clinical text context for input autofill
 */
type FillInputsTextContext = Partial<Record<TextInputId, string>>;

/**
 * Generic field definition for input filling.
 * Uses labels as stable keys for downstream inputs
 */
export interface InputField {
	label: string;
	calculation?: {
		components: string[];
		formula: string;
	};
	/** For a list field: the fields of one entry. */
	columns?: InputField[];
	description?: string;
	options?: string[];
	unit?: string;
	type?: "string" | "number" | "date" | "switch" | "boolean" | "list";
}

/** One entry of a list value: its fields by label. */
export type FillInputListEntry = Record<string, string | number | boolean | null>;

/**
 * Payload for the general input-fill handler.
 */
export interface FillInputsInputPayload {
	inputFields: InputField[];
	audioFiles?: ScribeAudioInput[];
	contextFiles?: FillInputsContextFile[];
	templateExamples?: string[];
	templateInformation?: string;
	textContext?: FillInputsTextContext;
}

interface FillInputSuggestion {
	citations?: CitationRequest[];
	/** For a list value: the sources of each entry, in order. */
	entryCitations?: CitationRequest[][];
	value: boolean | number | string | FillInputListEntry[];
}

export interface FillInputsResult {
	citationError?: boolean;
	ocrResults: OcrResult[];
	suggestions: Record<string, FillInputSuggestion>;
}

/**
 * Prompt message for LLM
 */
export interface PromptMessage {
	role: "system" | "user" | "assistant";
	content: string;
}
