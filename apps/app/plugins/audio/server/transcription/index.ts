import { isTranscriptionProvider } from "@/lib/transcription-protocol";
import type { LiveStreamInput } from "@/plugins/audio/live";

import type { LiveTranscriptionAdapter, TranscriptionAdapter } from "./adapter";
import {
	createCortiTranscriptionAdapter,
	endCortiStream,
	parseCortiConnection,
	startCortiStream,
} from "./adapters/corti";
import { isMistralRealtimeModel, startMistralRealtimeSession } from "./adapters/mistral-realtime";
import { createOpenAITranscriptionAdapter, isOpenAITranscriptionModel } from "./adapters/openai";
import { createOpenAICompatibleTranscriptionAdapter } from "./adapters/openai-compatible";
import {
	createOpenRouterTranscriptionAdapter,
	getOpenRouterTranscriptionOptions,
} from "./adapters/openrouter";
import { createTinfoilTranscriptionAdapter } from "./adapters/tinfoil";

export type { LiveTranscriptionAdapter, TranscriptionAdapter } from "./adapter";

interface ModelEndpoint {
	baseUrl: string | null;
	modelId: string;
	protocol: string;
}

/**
 * Realtime models stream from the browser while recording; every other
 * speech-to-text model transcribes the finished recording. Null for models
 * without a realtime session the browser can open itself.
 */
export const getLiveTranscriptionInput = (model: ModelEndpoint): LiveStreamInput | null => {
	if (model.protocol === "corti") {
		return "recording";
	}
	return isMistralRealtimeModel(model) ? "pcm16" : null;
};

/**
 * Which recording the client uploads for dictation. Browser recordings
 * (WebM/MP4) are compact enough for long sessions; only endpoints that reject
 * them get the browser's WAV copy, which is large and decoded in memory.
 * Chat models used for prompted transcription receive WAV, which every chat
 * audio adapter accepts.
 */
export const getTranscriptionAudioFormat = ({
	modelId,
	protocol,
	strategy,
}: {
	modelId: string;
	protocol: string;
	strategy: "direct" | "multimodal";
}): "original" | "wav" => {
	// Speech-to-text services always use their own endpoint, whatever the mode.
	if (isTranscriptionProvider(protocol)) {
		return "original";
	}
	if (strategy === "multimodal") {
		return "wav";
	}
	if (protocol === "openrouter" && getOpenRouterTranscriptionOptions(modelId).wavOnly) {
		return "wav";
	}
	return "original";
};

/**
 * Selects the speech-to-text adapter for a provider protocol. Returns undefined
 * when the protocol has no dedicated transcription endpoint; such models can
 * still transcribe through the prompted multimodal path.
 */
export const createTranscriptionAdapter = ({
	apiKey,
	baseUrl,
	isUserCredential = false,
	modelId,
	options,
	protocol,
}: {
	apiKey: string | undefined;
	baseUrl: string | null;
	isUserCredential?: boolean;
	modelId: string;
	/** Non-secret provider settings, such as Corti's client ID. */
	options?: Record<string, string>;
	protocol: string;
}): TranscriptionAdapter | undefined => {
	switch (protocol) {
		case "corti": {
			return createCortiTranscriptionAdapter({ apiKey, baseUrl, options });
		}
		case "tinfoil": {
			return createTinfoilTranscriptionAdapter({ apiKey, baseUrl, isUserCredential, modelId });
		}
		case "openai": {
			return isOpenAITranscriptionModel(modelId)
				? createOpenAITranscriptionAdapter({ apiKey, modelId })
				: undefined;
		}
		case "openai-compatible": {
			return createOpenAICompatibleTranscriptionAdapter({ apiKey, baseUrl, modelId });
		}
		case "openrouter": {
			return createOpenRouterTranscriptionAdapter({ apiKey, modelId });
		}
		default: {
			return undefined;
		}
	}
};

/** The model's realtime session, if the browser can stream to it while recording. */
export const createLiveTranscriptionAdapter = ({
	apiKey,
	options,
	...model
}: ModelEndpoint & {
	apiKey: string | undefined;
	options?: Record<string, string>;
}): LiveTranscriptionAdapter | undefined => {
	const input = getLiveTranscriptionInput(model);
	if (!input) {
		return undefined;
	}
	if (model.protocol === "corti") {
		const credentials = { apiKey, baseUrl: model.baseUrl, options };
		return {
			end: (sessionId) => endCortiStream(parseCortiConnection(credentials), sessionId),
			input,
			start: async () => {
				const { interactionId, websocketUrl } = await startCortiStream(
					parseCortiConnection(credentials),
				);
				return { protocol: "corti", sessionId: interactionId, websocketUrl };
			},
		};
	}
	const { baseUrl, modelId } = model;
	return {
		input,
		start: () => startMistralRealtimeSession({ apiKey, baseUrl: baseUrl ?? "", modelId }),
	};
};
