import type { Database } from "@repo/database";
import { generateText } from "ai";

import { getBase64Payload } from "@/lib/input-fill-limits";
import { AI_SCRIBE_STT_EVENT_NAME } from "@/lib/usage-event-names";
import type { StandardUsage } from "@/lib/usage-logging";
import { USER_MESSAGES } from "@/lib/user-messages";
import { logMediaPreprocessingUsage } from "@/orpc/scribe/handlers/preprocessing-usage";
import { buildCallOptions } from "@/orpc/scribe/providers";
import type { ResolvedModel } from "@/orpc/scribe/providers";
import type { AudioFile } from "@/orpc/scribe/types";
import type { TranscriptionResult } from "@/plugins/audio/transcription-types";

import { SCRIBE_AUDIO_TRANSCRIPTION_PROMPT } from "./transcription-prompt";

interface PreparedAudioContentPart {
	data: Buffer;
	filename: string;
	mediaType: string;
	type: "file";
}

const OPENAI_CHAT_AUDIO_MEDIA_TYPES = new Set(["audio/mp3", "audio/mpeg", "audio/wav"]);

const OPENROUTER_AUDIO_MEDIA_TYPES = new Set([
	"audio/aac",
	"audio/aiff",
	"audio/flac",
	"audio/m4a",
	"audio/mp3",
	"audio/mp4",
	"audio/mpeg",
	"audio/ogg",
	"audio/pcm16",
	"audio/pcm24",
	"audio/wav",
]);

/**
 * Normalizes media types before handing them to AI SDK provider adapters.
 *
 * Browser recordings often include codec parameters such as
 * `audio/webm;codecs=opus`. The provider adapters branch on the base MIME type,
 * so stripping parameters prevents false incompatibilities while preserving the
 * actual container format.
 */
const normalizeAudioMediaType = (mimeType: string | undefined): string => {
	const baseType = mimeType?.split(";")[0]?.trim().toLowerCase();

	switch (baseType) {
		case "audio/x-wav":
		case "audio/wave": {
			return "audio/wav";
		}
		case "audio/x-m4a": {
			return "audio/m4a";
		}
		case "":
		case undefined: {
			return "audio/webm";
		}
		default: {
			return baseType;
		}
	}
};

const toBuffer = (data: string): Buffer => Buffer.from(getBase64Payload(data), "base64");

const createAudioPart = (
	data: string,
	mediaType: string,
	index: number,
): PreparedAudioContentPart => {
	const buffer = toBuffer(data);
	if (buffer.length === 0) {
		throw new Error(`Audioaufnahme ${index + 1} enthält keine Audiodaten.`);
	}

	return {
		data: buffer,
		filename: `aufnahme-${index + 1}.${mediaType.replace("audio/", "")}`,
		mediaType,
		type: "file",
	};
};

const getAudioFilename = (mediaType: string, index: number): string =>
	`aufnahme-${index + 1}.${mediaType.replace("audio/", "")}`;

const getAudioPayloadSummary = (audioFile: AudioFile, index: number) => ({
	index: index + 1,
	mediaType: audioFile.mimeType,
	payloadBytes: toBuffer(audioFile.data).length,
	wavFallbackBytes: audioFile.wavFallback ? toBuffer(audioFile.wavFallback.data).length : undefined,
});

const getWavFallbackPart = (
	audioFile: AudioFile,
	index: number,
): PreparedAudioContentPart | null => {
	if (!audioFile.wavFallback) {
		return null;
	}

	return createAudioPart(audioFile.wavFallback.data, "audio/wav", index);
};

const getUnsupportedAudioMessage = (mediaType: string, providerProtocol: string): string =>
	`Das Audioformat ${mediaType} wird vom Provider ${providerProtocol} in diesem Pfad nicht direkt unterstuetzt. Bitte erneut aufnehmen oder einen Audio-faehigen Provider waehlen.`;

/**
 * Selects the truthful audio variant for AI SDK native multimodal input.
 *
 * Gemini-like providers should receive the original browser recording when
 * possible. OpenAI/OpenAI-compatible chat adapters only accept WAV/MP3 audio,
 * while OpenRouter accepts several formats but not WebM. In those cases this
 * function uses the client-generated PCM WAV fallback instead of pretending
 * that the original bytes are WAV.
 */
const selectNativeAudioPart = (
	audioFile: AudioFile,
	resolvedModel: ResolvedModel,
	index: number,
): PreparedAudioContentPart => {
	const mediaType = normalizeAudioMediaType(audioFile.mimeType);

	if (resolvedModel.providerProtocol === "openrouter") {
		if (OPENROUTER_AUDIO_MEDIA_TYPES.has(mediaType)) {
			return createAudioPart(audioFile.data, mediaType, index);
		}

		const fallback = getWavFallbackPart(audioFile, index);
		if (fallback) {
			return fallback;
		}

		throw new Error(getUnsupportedAudioMessage(mediaType, "OpenRouter"));
	}

	if (
		resolvedModel.providerProtocol === "openai" ||
		resolvedModel.providerProtocol === "openai-compatible"
	) {
		if (OPENAI_CHAT_AUDIO_MEDIA_TYPES.has(mediaType)) {
			return createAudioPart(audioFile.data, mediaType, index);
		}

		const fallback = getWavFallbackPart(audioFile, index);
		if (fallback) {
			return fallback;
		}

		throw new Error(getUnsupportedAudioMessage(mediaType, resolvedModel.providerProtocol));
	}

	return createAudioPart(audioFile.data, mediaType, index);
};

/**
 * Transcribes one recording with a dedicated speech-to-text model.
 *
 * This path is used when the configured audio model exposes a transcription
 * adapter, such as OpenAI `whisper-1`, Mistral Voxtral or OpenRouter STT
 * models. The original browser recording is preferred because transcription
 * endpoints accept a broader set of containers than chat/audio adapters.
 * Timing and speakers are logged for review unless ZDR applies.
 */
/** Decoded recording bytes; the WAV copy is only for endpoints that need it. */
export interface RecordingAudio {
	data: Buffer;
	mimeType: string;
	wavFallback?: Buffer;
}

export const decodeAudioFile = (audioFile: AudioFile): RecordingAudio => ({
	data: toBuffer(audioFile.data),
	mimeType: audioFile.mimeType,
	...(audioFile.wavFallback ? { wavFallback: toBuffer(audioFile.wavFallback.data) } : {}),
});

export const transcribeAudioRecording = async ({
	audio,
	db,
	index,
	resolvedModel,
	userId,
	zdr,
}: {
	audio: RecordingAudio;
	db?: Database;
	index: number;
	resolvedModel: ResolvedModel;
	userId?: string;
	zdr?: boolean;
}): Promise<TranscriptionResult> => {
	if (!resolvedModel.transcribeAudio) {
		throw new Error(USER_MESSAGES.audioNotSupported);
	}

	if (audio.data.length === 0) {
		throw new Error(`Audioaufnahme ${index + 1} enthält keine Audiodaten.`);
	}
	const mediaType = normalizeAudioMediaType(audio.mimeType);
	const requestStartedAt = Date.now();
	const { providerMetadata, usage, ...output } = await resolvedModel.transcribeAudio({
		data: audio.data,
		filename: getAudioFilename(mediaType, index),
		mediaType,
		...(audio.wavFallback ? { wavFallback: audio.wavFallback } : {}),
	});
	const timeToCompletionMs = Date.now() - requestStartedAt;
	const result: TranscriptionResult = { ...output, backend: "stt", text: output.text.trim() };
	logMediaPreprocessingUsage({
		db,
		inputData: {
			audioFiles: [
				{
					index: index + 1,
					mediaType: audio.mimeType,
					payloadBytes: audio.data.length,
					wavFallbackBytes: audio.wavFallback?.length,
				},
			],
		},
		isOpenRouter: resolvedModel.isOpenRouter,
		metadata: {
			credentialSource: resolvedModel.credentialSource,
			endpoint: "stt:direct",
			promptLabel: "stt:direct",
			promptName: "stt:direct",
			providerProtocol: resolvedModel.providerProtocol,
			// Billing units the provider reports, such as service credits or audio seconds.
			...(usage ? { providerUsage: usage } : {}),
			strategy: "direct",
			// Timed words contain transcript content: never persist them for ZDR requests.
			...(!zdr && (result.segments || result.words)
				? {
						transcriptionDetails: {
							...(result.segments ? { segments: result.segments } : {}),
							...(result.words ? { words: result.words } : {}),
						},
					}
				: {}),
		},
		modelName: resolvedModel.modelName,
		name: AI_SCRIBE_STT_EVENT_NAME,
		providerMetadata,
		result: result.text,
		standardUsage: usage as StandardUsage | undefined,
		timing: { timeToCompletionMs },
		userId,
		zdr,
	});
	return result;
};

/**
 * Transcribes audio with a prompted multimodal chat model.
 *
 * Used when the speech-to-text slot is configured in multimodal mode: the
 * recordings are attached natively to a single chat request together with a
 * transcription prompt, and the response text is used as the transcript. This
 * allows on-prem or general multimodal models without a dedicated STT endpoint
 * to act as transcription models, including domain steering via the prompt.
 */
export const transcribeAudioFilesWithPrompt = async ({
	audioFiles,
	db,
	prompt,
	resolvedModel,
	userId,
	zdr,
}: {
	audioFiles: AudioFile[];
	db?: Database;
	prompt?: string;
	resolvedModel: ResolvedModel;
	userId?: string;
	zdr?: boolean;
}): Promise<string[]> => {
	const promptText = prompt?.trim() || SCRIBE_AUDIO_TRANSCRIPTION_PROMPT;
	const contentParts = audioFiles.map((audioFile, index) =>
		selectNativeAudioPart(audioFile, resolvedModel, index),
	);

	const requestStartedAt = Date.now();
	const result = await generateText({
		messages: [
			{
				content: [{ text: promptText, type: "text" }, ...contentParts],
				role: "user",
			},
		],
		model: resolvedModel.model,
		...buildCallOptions({
			includeUsage: true,
			model: resolvedModel,
			userId,
			zdr,
		}),
	});
	const timeToCompletionMs = Date.now() - requestStartedAt;

	const transcript = result.text.trim();
	await logMediaPreprocessingUsage({
		db,
		inputData: {
			audioFiles: audioFiles.map(getAudioPayloadSummary),
		},
		isOpenRouter: resolvedModel.isOpenRouter,
		metadata: {
			credentialSource: resolvedModel.credentialSource,
			endpoint: "stt:prompt",
			promptLabel: "stt:prompt",
			promptName: "stt:prompt",
			providerProtocol: resolvedModel.providerProtocol,
			strategy: "multimodal",
		},
		modelName: resolvedModel.modelName,
		name: AI_SCRIBE_STT_EVENT_NAME,
		providerMetadata: (result as { providerMetadata?: Record<string, unknown> }).providerMetadata,
		result: transcript,
		standardUsage: result.usage as StandardUsage,
		timing: { timeToCompletionMs },
		userId,
		zdr,
	});
	return transcript ? [transcript] : [];
};
