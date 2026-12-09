import { extractTranscriptTiming, requireTranscriptText } from "../adapter";
import type { TranscriptionAdapter } from "../adapter";

const getOpenRouterAudioFormat = (mediaType: string): string => {
	const baseType = mediaType.split(";")[0]?.trim().toLowerCase();

	switch (baseType) {
		case "audio/mpeg":
		case "audio/mp3": {
			return "mp3";
		}
		case "audio/mp4":
		case "audio/m4a":
		case "audio/x-m4a": {
			return "m4a";
		}
		case "audio/wave":
		case "audio/wav":
		case "audio/x-wav": {
			return "wav";
		}
		case "audio/webm": {
			return "webm";
		}
		case "audio/ogg": {
			return "ogg";
		}
		case "audio/flac": {
			return "flac";
		}
		case "audio/aac": {
			return "aac";
		}
		case "audio/aiff": {
			return "aiff";
		}
		default: {
			return baseType?.replace(/^audio\//, "") || "webm";
		}
	}
};

/**
 * Timing and diarization options for models whose OpenRouter routes document
 * them. Everything else keeps the plain German transcription request.
 */
export const getOpenRouterTranscriptionOptions = (
	modelId: string,
): { body: Record<string, unknown>; wavOnly?: boolean; wordSegments: boolean } => {
	// Routes to Mistral Transcribe 2 (global and EU endpoint tags); older Voxtral
	// 2507 models are hosted elsewhere and keep the plain request. Mistral rejects
	// a language hint together with timestamps. OpenRouter normalizes the word
	// timing into `words` but does not forward Mistral's `diarize` (verified live,
	// October 2026): speakers need MAI-Transcribe 2 here or Mistral's own API.
	if (modelId === "mistralai/voxtral-mini-transcribe") {
		return {
			body: { response_format: "verbose_json", timestamp_granularities: ["word"] },
			wordSegments: false,
		};
	}
	// Azure diarizes per phrase and labels words; it rejects WebM recordings (HTTP 400).
	// MAI-Transcribe 2.5 takes the same request (verified live, December 2026).
	if (/^microsoft\/mai-transcribe-2(?:\.\d+)?$/u.test(modelId)) {
		return {
			body: {
				language: "de",
				provider: { options: { azure: { diarization: { enabled: true } } } },
				response_format: "verbose_json",
				timestamp_granularities: ["segment", "word"],
			},
			wavOnly: true,
			wordSegments: false,
		};
	}
	if (modelId === "openai/whisper-1" || modelId === "openai/whisper-large-v3") {
		return {
			body: {
				language: "de",
				response_format: "verbose_json",
				timestamp_granularities: ["segment", "word"],
			},
			wordSegments: false,
		};
	}
	return { body: { language: "de" }, wordSegments: false };
};

export const createOpenRouterTranscriptionAdapter = ({
	apiKey,
	modelId,
}: {
	apiKey: string | undefined;
	modelId: string;
}): TranscriptionAdapter => {
	const options = getOpenRouterTranscriptionOptions(modelId);
	return async ({ data, mediaType, wavFallback }) => {
		const useWav = options.wavOnly && wavFallback && getOpenRouterAudioFormat(mediaType) !== "wav";
		const response = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
			body: JSON.stringify({
				...options.body,
				input_audio: {
					data: (useWav ? wavFallback : data).toString("base64"),
					format: useWav ? "wav" : getOpenRouterAudioFormat(mediaType),
				},
				model: modelId,
			}),
			headers: {
				...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
				"Content-Type": "application/json",
			},
			method: "POST",
		});

		if (!response.ok) {
			throw new Error(`OpenRouter-Transkription fehlgeschlagen: HTTP ${response.status}`);
		}

		const body = (await response.json()) as {
			text?: unknown;
			transcription?: unknown;
			usage?: unknown;
		};
		const text = requireTranscriptText(
			typeof body.text === "string" ? body.text : body.transcription,
			"OpenRouter-Transkription lieferte keinen Text.",
		);
		return {
			...extractTranscriptTiming(body, { wordSegments: options.wordSegments }),
			providerMetadata: { openrouter: { usage: body.usage } },
			text,
			usage: body.usage,
		};
	};
};
