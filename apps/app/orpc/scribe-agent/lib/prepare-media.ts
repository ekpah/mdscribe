import type { Database } from "@repo/database";
import type { ModelMessage } from "ai";

import {
	createContextFileParts,
	extractContextFileText,
	formatContextFileMetadataForPrompt,
} from "@/orpc/scribe/handlers/context-file-input";
import {
	validateScribeAudioFiles,
	validateScribeContextFiles,
} from "@/orpc/scribe/handlers/media-limits";
import type { ContextFilePayloadSummary } from "@/orpc/scribe/handlers/media-limits";
import type { AgentGenerationStrategy, MediaPlan } from "@/orpc/scribe/providers";
import type { FillInputsContextFile, ScribeAudioInput } from "@/orpc/scribe/types";
import { audioPlugin } from "@/plugins/audio/server";

/** AI SDK file part for context files the agent's model reads natively. */
interface PreparedFilePart {
	data: Buffer;
	filename?: string;
	mediaType: string;
	type: "file";
}

export interface PreparedAgentMedia {
	/** File parts attached natively to the standard model's user turn. */
	nativeContentParts: PreparedFilePart[];
	/** Text blocks (transcripts / extracted file text / metadata) injected as context. */
	injectedTextBlocks: string[];
	/** Context plugin instructions for the agent's system prompt. */
	systemParts: string[];
	/** Extracted text from preprocessed files. Empty when files were native or absent. */
	fileTextContext: string;
	fileSummaries: ContextFilePayloadSummary[];
	usedTranscription: boolean;
	usedFilePreprocessing: boolean;
	fileMode?: string;
}

const EMPTY_PREPARED_MEDIA: PreparedAgentMedia = {
	fileSummaries: [],
	fileTextContext: "",
	injectedTextBlocks: [],
	nativeContentParts: [],
	systemParts: [],
	usedFilePreprocessing: false,
	usedTranscription: false,
};

const describeMediaMode = (plan: MediaPlan<unknown> | undefined): string | undefined => {
	if (!plan) {
		return undefined;
	}
	return plan.mode === "native" ? "native" : `preprocess-${plan.strategy}`;
};

/**
 * Prepares the agent's per-turn audio/file attachments for the standard model.
 *
 * Reuses the shared scribe media pipeline: the document slot takes precedence
 * over native vision; audio arrives as the audio plugin's transcripts. The
 * returned `nativeContentParts` are appended to the latest user turn while
 * `injectedTextBlocks` carry transcripts, structured OCR, and metadata.
 */
export const prepareAgentMedia = async ({
	audioFiles,
	contextFiles,
	db,
	strategy,
	userId,
	zdr,
}: {
	audioFiles: ScribeAudioInput[];
	contextFiles: FillInputsContextFile[];
	db: Database;
	strategy: AgentGenerationStrategy;
	userId: string;
	zdr: boolean;
}): Promise<PreparedAgentMedia> => {
	const hasAudio = audioFiles.length > 0;
	const hasFiles = contextFiles.length > 0;
	if (!(hasAudio || hasFiles)) {
		return EMPTY_PREPARED_MEDIA;
	}

	validateScribeAudioFiles(audioFiles);
	const fileSummaries = validateScribeContextFiles(contextFiles);

	const nativeContentParts: PreparedFilePart[] = [];
	const injectedTextBlocks: string[] = [];
	const systemParts: string[] = [];
	let fileTextContext = "";
	let usedFilePreprocessing = false;

	const audioPart = audioPlugin.prompt(audioFiles);
	if (audioPart) {
		injectedTextBlocks.push(audioPart.context);
		if (audioPart.system) {
			systemParts.push(audioPart.system);
		}
	}

	const filesPlan = strategy.files;
	if (hasFiles && filesPlan) {
		if (filesPlan.mode === "native") {
			nativeContentParts.push(...createContextFileParts(contextFiles));
			const metadataBlock = formatContextFileMetadataForPrompt(contextFiles);
			if (metadataBlock) {
				injectedTextBlocks.push(metadataBlock);
			}
		} else {
			fileTextContext = await extractContextFileText({
				contextFiles,
				db,
				modelSelection: filesPlan.selection,
				userId,
				zdr,
			});
			if (fileTextContext) {
				injectedTextBlocks.push(fileTextContext);
				usedFilePreprocessing = true;
			}
		}
	}

	return {
		fileMode: describeMediaMode(filesPlan),
		fileSummaries,
		fileTextContext,
		injectedTextBlocks,
		nativeContentParts,
		systemParts,
		usedFilePreprocessing,
		usedTranscription: Boolean(audioPart),
	};
};

/**
 * Appends the prepared media to the latest user turn so the standard model sees
 * it alongside the instruction: injected transcripts/extracted text as a text
 * part, and native recordings/files as file parts. Earlier turns are left
 * untouched — attachments belong to the message that carried them.
 */
export const injectMediaIntoLastUserMessage = (
	messages: ModelMessage[],
	media: PreparedAgentMedia,
): ModelMessage[] => {
	if (media.injectedTextBlocks.length === 0 && media.nativeContentParts.length === 0) {
		return messages;
	}

	const lastIndex = messages.length - 1;
	const lastMessage = messages[lastIndex];
	if (!lastMessage || lastMessage.role !== "user") {
		return messages;
	}

	const baseParts =
		typeof lastMessage.content === "string"
			? [{ text: lastMessage.content, type: "text" as const }]
			: lastMessage.content;

	const injectedTextParts =
		media.injectedTextBlocks.length > 0
			? [{ text: media.injectedTextBlocks.join("\n\n"), type: "text" as const }]
			: [];

	const next = [...messages];
	next[lastIndex] = {
		...lastMessage,
		content: [...baseParts, ...injectedTextParts, ...media.nativeContentParts],
	} as ModelMessage;
	return next;
};
