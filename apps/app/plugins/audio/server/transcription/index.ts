import type { LiveStreamInput } from "@/plugins/audio/live";
import { getServiceProvider } from "@/providers";
import type { ServiceConnection, TranscriptionServiceProvider } from "@/providers/types";

import type { LiveTranscriptionAdapter, TranscriptionAdapter } from "./adapter";
import { isMistralRealtimeModel, startMistralRealtimeSession } from "./adapters/mistral-realtime";
import { createOpenAITranscriptionAdapter, isOpenAITranscriptionModel } from "./adapters/openai";
import { createOpenAICompatibleTranscriptionAdapter } from "./adapters/openai-compatible";
import {
	createOpenRouterTranscriptionAdapter,
	getOpenRouterTranscriptionOptions,
} from "./adapters/openrouter";
import { createTinfoilTranscriptionAdapter } from "./adapters/tinfoil";

export type { LiveTranscriptionAdapter, TranscriptionAdapter } from "./adapter";

const getTranscriptionService = (protocol: string): TranscriptionServiceProvider | undefined => {
	const service = getServiceProvider(protocol);
	return service?.kind === "transcription" ? service : undefined;
};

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
	const service = getTranscriptionService(model.protocol);
	if (service) {
		return service.live?.input ?? null;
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
	if (getTranscriptionService(protocol)) {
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
	/** Non-secret provider settings, such as a service's client ID. */
	options?: Record<string, string>;
	protocol: string;
}): TranscriptionAdapter | undefined => {
	const service = getTranscriptionService(protocol);
	if (service) {
		return service.createTranscriptionAdapter({
			apiKey,
			baseUrl: baseUrl ?? "",
			options: options ?? {},
		});
	}
	switch (protocol) {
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
	const live = getTranscriptionService(model.protocol)?.live;
	if (live) {
		const connection: ServiceConnection = {
			apiKey,
			baseUrl: model.baseUrl ?? "",
			options: options ?? {},
		};
		const { end } = live;
		return {
			...(end ? { end: (sessionId: string) => end(connection, sessionId) } : {}),
			input,
			start: () => live.start(connection),
		};
	}
	const { baseUrl, modelId } = model;
	return {
		input,
		start: () => startMistralRealtimeSession({ apiKey, baseUrl: baseUrl ?? "", modelId }),
	};
};
