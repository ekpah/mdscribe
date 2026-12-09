import { ORPCError } from "@orpc/server";

import {
	FILL_INPUT_PAYLOAD_LIMITS,
	formatPayloadBytes,
	getAudioTranscriptError,
	getContextDocumentPayloadByteLength,
} from "@/lib/input-fill-limits";
import type { FillInputsContextFile, ScribeAudioInput } from "@/orpc/scribe/types";
import { isAudioTranscriptDocument } from "@/plugins/audio/server";

export interface ContextFilePayloadSummary {
	index: number;
	mediaType?: string;
	name: string;
	payloadBytes: number;
	size?: number;
}

export const assertAtMost = (value: number, limit: number, message: string) => {
	if (value > limit) {
		throw new ORPCError("BAD_REQUEST", { message });
	}
};

/**
 * Enforce the shared audio limits. Drafting requests take only the audio
 * plugin's transcripts; a raw recording is refused, so no audio reaches Core.
 */
export const validateScribeAudioFiles = (audioFiles: ScribeAudioInput[]): void => {
	assertAtMost(
		audioFiles.length,
		FILL_INPUT_PAYLOAD_LIMITS.maxAudioFiles,
		`Maximal ${FILL_INPUT_PAYLOAD_LIMITS.maxAudioFiles} Audioaufnahmen können berücksichtigt werden.`,
	);
	for (const [index, audioFile] of audioFiles.entries()) {
		const message = isAudioTranscriptDocument(audioFile)
			? getAudioTranscriptError(audioFile, index)
			: `Aufnahme ${index + 1} wurde nicht transkribiert. Bitte ein Spracherkennungsmodell konfigurieren.`;
		if (message) {
			throw new ORPCError("BAD_REQUEST", { message });
		}
	}
};

/** Enforce the shared context-file limits and summarize each file for usage logging. */
export const validateScribeContextFiles = (
	contextFiles: FillInputsContextFile[],
): ContextFilePayloadSummary[] => {
	assertAtMost(
		contextFiles.length,
		FILL_INPUT_PAYLOAD_LIMITS.maxContextFiles,
		`Maximal ${FILL_INPUT_PAYLOAD_LIMITS.maxContextFiles} Dateien können berücksichtigt werden.`,
	);

	const summaries = contextFiles.map((file, index): ContextFilePayloadSummary => {
		const payloadBytes = getContextDocumentPayloadByteLength(file);
		assertAtMost(
			payloadBytes,
			FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes,
			`Die Datei "${file.name}" ist zu groß. Maximal erlaubt sind ${formatPayloadBytes(FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes)} pro Datei.`,
		);
		return {
			index: index + 1,
			...(file.kind === "ocr" ? {} : { mediaType: file.mimeType, size: file.size }),
			name: file.name,
			payloadBytes,
		};
	});

	assertAtMost(
		summaries.reduce((sum, file) => sum + file.payloadBytes, 0),
		FILL_INPUT_PAYLOAD_LIMITS.maxContextFilesTotalBytes,
		`Die Dateien sind zusammen zu groß. Maximal erlaubt sind ${formatPayloadBytes(FILL_INPUT_PAYLOAD_LIMITS.maxContextFilesTotalBytes)}.`,
	);

	return summaries;
};
