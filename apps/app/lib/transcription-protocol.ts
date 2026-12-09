import { isOcrProvider } from "./ocr-protocol";

/** Dedicated speech-to-text services: one fixed model, usable only as audio model. */
export const TRANSCRIPTION_MODEL_IDS = {
	corti: "corti-transcripts",
} as const;

export type TranscriptionProviderProtocol = keyof typeof TRANSCRIPTION_MODEL_IDS;

export const isTranscriptionProvider = (
	protocol: string,
): protocol is TranscriptionProviderProtocol => Object.hasOwn(TRANSCRIPTION_MODEL_IDS, protocol);

/** OCR and speech-to-text services: no chat model, no BYOK, no custom models. */
export const isMediaServiceProvider = (protocol: string): boolean =>
	isOcrProvider(protocol) || isTranscriptionProvider(protocol);

export const CORTI_DEFAULT_BASE_URL = "https://api.eu.corti.app/v2";
