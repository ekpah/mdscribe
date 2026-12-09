import { normalizeOpenAICompatibleBaseUrl } from "@/lib/openai-compatible";
import type { TranscriptTiming } from "@/plugins/audio/transcription-types";

import { extractTranscriptTiming, requireTranscriptText } from "../adapter";
import type { TranscriptionAdapter, TranscriptionInput } from "../adapter";

const MISTRAL_TRANSCRIPTION_ENDPOINT = "https://api.mistral.ai/v1/audio/transcriptions";
/** Mistral Transcribe 2 models documented with `diarize` and word timestamps. */
const MISTRAL_DIARIZATION_MODELS = new Set(["voxtral-mini-latest", "voxtral-mini-2602"]);

const isMistralTranscriptionEndpoint = (endpoint: string, modelId: string): boolean =>
	endpoint === MISTRAL_TRANSCRIPTION_ENDPOINT && MISTRAL_DIARIZATION_MODELS.has(modelId);

/**
 * Gives each word the speaker of the diarized segment containing its midpoint.
 * Words outside every segment keep no speaker and continue the previous turn.
 */
const assignSegmentSpeakers = (
	words: TranscriptTiming[],
	segments: TranscriptTiming[],
): TranscriptTiming[] =>
	words.map((word) => {
		const midpoint = (word.start + word.end) / 2;
		const speaker = segments.find(
			(segment) => segment.start <= midpoint && midpoint <= segment.end,
		)?.speaker;
		return speaker === undefined ? word : { ...word, speaker };
	});

/**
 * Multipart `/audio/transcriptions` for OpenAI-compatible servers. Generic
 * servers (vLLM, local Whisper) receive only file and model; timing is kept
 * when they return it anyway.
 *
 * Mistral Transcribe 2 rejects `diarize` with word granularity (HTTP 422,
 * verified live), so it gets two parallel requests: diarized segments, which
 * carry text and speakers, and word timing, whose words then inherit their
 * segment's speaker. A failed word request only costs word precision.
 */
export const createOpenAICompatibleTranscriptionAdapter = ({
	apiKey,
	baseUrl,
	modelId,
}: {
	apiKey: string | undefined;
	baseUrl: string | null;
	modelId: string;
}): TranscriptionAdapter => {
	if (!baseUrl) {
		throw new Error("OpenAI-compatible provider is missing a base URL");
	}
	const endpoint = `${normalizeOpenAICompatibleBaseUrl(baseUrl)}/audio/transcriptions`;
	const request = async (
		{ data, filename, mediaType }: TranscriptionInput,
		fields: Record<string, string> = {},
	) => {
		const formData = new FormData();
		formData.append("file", new File([new Uint8Array(data)], filename, { type: mediaType }));
		formData.append("model", modelId);
		for (const [name, value] of Object.entries(fields)) {
			formData.append(name, value);
		}

		const response = await fetch(endpoint, {
			body: formData,
			...(apiKey ? { headers: { Authorization: `Bearer ${apiKey}` } } : {}),
			method: "POST",
		});

		if (!response.ok) {
			throw new Error(`Transkription fehlgeschlagen: HTTP ${response.status}`);
		}

		return (await response.json()) as { text?: unknown };
	};

	if (!isMistralTranscriptionEndpoint(endpoint, modelId)) {
		return async (input) => {
			const body = await request(input);
			return {
				...extractTranscriptTiming(body),
				providerMetadata: body as Record<string, unknown>,
				text: requireTranscriptText(body.text, "Transkription lieferte keinen Text."),
			};
		};
	}

	return async (input) => {
		// Unlike OpenAI, Mistral uses unbracketed multipart field names.
		const [diarized, timed] = await Promise.allSettled([
			request(input, { diarize: "true", timestamp_granularities: "segment" }),
			request(input, { timestamp_granularities: "word" }),
		]);
		if (diarized.status === "rejected") {
			throw diarized.reason;
		}
		const { segments, ...details } = extractTranscriptTiming(diarized.value);
		// Mistral returns requested word timing as text-bearing segments.
		const words =
			timed.status === "fulfilled"
				? extractTranscriptTiming(timed.value, { wordSegments: true }).words
				: undefined;
		return {
			...details,
			...(segments ? { segments } : {}),
			...(words ? { words: segments ? assignSegmentSpeakers(words, segments) : words } : {}),
			providerMetadata: diarized.value as Record<string, unknown>,
			text: requireTranscriptText(diarized.value.text, "Transkription lieferte keinen Text."),
		};
	};
};
