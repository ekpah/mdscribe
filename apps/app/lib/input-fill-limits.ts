import type { ContextDocument } from "@/lib/ocr-types";
import type { AudioTranscriptDocument } from "@/plugins/audio/ui";

export const FILL_INPUT_PAYLOAD_LIMITS = {
	maxAudioFiles: 10,
	maxAudioPayloadBytesPerRecording: 12 * 1024 * 1024,
	maxAudioPayloadBytesTotal: 120 * 1024 * 1024,
	/** About two hours of dictation; transcripts replace the recording bytes. */
	maxAudioTranscriptCharacters: 150_000,
	maxContextFileBytes: 10 * 1024 * 1024,
	maxContextFiles: 5,
	maxContextFilesTotalBytes: 25 * 1024 * 1024,
	maxInputFieldDescriptionCharacters: 2000,
	maxInputFieldLabelCharacters: 200,
	maxInputFields: 100,
	maxTemplateExamples: 10,
	maxTemplateExamplesCharacters: 50_000,
	maxTemplateInformationCharacters: 10_000,
	maxTextContextCharacters: 30_000,
	/**
	 * One dictation upload for speech-to-text. Browser Opus/AAC records about
	 * 4–16 KB/s, so this covers several hours; the 16 kHz mono WAV that some
	 * endpoints need (32 KB/s) about 50 minutes.
	 */
	maxTranscriptionAudioBytes: 100 * 1024 * 1024,
} as const;

export const getBase64Payload = (value: string | undefined): string =>
	(value ?? "").split(",").at(-1)?.replaceAll(/\s/g, "") ?? "";

export const getBase64DecodedByteLength = (value: string | undefined): number => {
	const normalized = getBase64Payload(value);
	if (!normalized) {
		return 0;
	}

	let padding = 0;
	if (normalized.endsWith("==")) {
		padding = 2;
	} else if (normalized.endsWith("=")) {
		padding = 1;
	}

	return Math.max(0, Math.floor((normalized.length * 3) / 4) - padding);
};

/** Count the submitted representation, including OCR text/geometry but never absent image bytes. */
export const getContextDocumentPayloadByteLength = (file: ContextDocument): number =>
	file.kind === "ocr"
		? new TextEncoder().encode(JSON.stringify(file)).byteLength
		: getBase64DecodedByteLength(file.data) +
			(file.ocrResult ? new TextEncoder().encode(JSON.stringify(file.ocrResult)).byteLength : 0);

/** Returns a German error message when a submitted transcript is unusable. */
export const getAudioTranscriptError = (
	transcript: AudioTranscriptDocument,
	index: number,
): string | undefined => {
	if (
		transcript.id !== undefined &&
		(typeof transcript.id !== "string" || transcript.id.length > 256)
	) {
		return `Aufnahme ${index + 1} hat eine ungültige ID.`;
	}
	if (typeof transcript.name !== "string" || transcript.name.length > 1024) {
		return `Aufnahme ${index + 1} hat einen ungültigen Namen.`;
	}
	if (typeof transcript.text !== "string" || !transcript.text.trim()) {
		return `Das Transkript von Aufnahme ${index + 1} ist leer.`;
	}
	if (transcript.text.length > FILL_INPUT_PAYLOAD_LIMITS.maxAudioTranscriptCharacters) {
		return `Das Transkript von Aufnahme ${index + 1} ist zu lang. Maximal ${FILL_INPUT_PAYLOAD_LIMITS.maxAudioTranscriptCharacters.toLocaleString("de-DE")} Zeichen möglich.`;
	}
	return undefined;
};

export const formatPayloadBytes = (bytes: number): string => {
	if (bytes >= 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toLocaleString("de-DE", {
			maximumFractionDigits: 1,
			minimumFractionDigits: 0,
		})} MB`;
	}

	return `${Math.ceil(bytes / 1024).toLocaleString("de-DE")} KB`;
};
