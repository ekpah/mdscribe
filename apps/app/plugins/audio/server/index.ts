import "server-only";
import { defineContextPlugin } from "@/plugins/context-plugin";

import type { AudioTranscriptDocument } from "../transcription-types";
import { getAudioPromptPart } from "./prompt";

/**
 * Headless part of the audio plugin: recordings reach only its own
 * `transcribeAudio` endpoint, and Core receives the finished transcripts
 * through `prompt`. Its transcription slot is today's speech-to-text default.
 */
export const audioPlugin = defineContextPlugin<readonly AudioTranscriptDocument[]>({
	id: "audio",
	models: { transcription: { kind: "speech-to-text" } },
	prefix: "audio://",
	prompt: getAudioPromptPart,
	title: "Audio",
});

export { transcribeAudioHandler } from "./handler";
export { endLiveTranscriptionHandler, startLiveTranscriptionHandler } from "./live";
export { getLiveTranscriptionInput, getTranscriptionAudioFormat } from "./transcription";
export { callCortiApi, parseCortiConnection } from "./transcription/adapters/corti";
export { isAudioTranscriptDocument } from "../transcription-types";
export type { AudioTranscriptDocument } from "../transcription-types";
