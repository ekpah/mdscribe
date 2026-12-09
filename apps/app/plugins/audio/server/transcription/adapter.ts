import { z } from "zod";

import type { LiveSession, LiveStreamInput } from "@/plugins/audio/live";
import type { TranscriptTiming, TranscriptionResult } from "@/plugins/audio/transcription-types";

export interface TranscriptionInput {
	data: Buffer;
	filename: string;
	mediaType: string;
	/** Browser-made PCM WAV copy for endpoints that reject the original container. */
	wavFallback?: Buffer;
}

/** Adapter output: normalized transcript plus provider usage for logging. */
export type TranscriptionOutput = Omit<TranscriptionResult, "backend"> & {
	providerMetadata?: Record<string, unknown>;
	usage?: unknown;
};

/**
 * Contract for a speech-to-text endpoint behind `ResolvedModel.transcribeAudio`.
 *
 * Adapters own provider request options, response validation and normalizing
 * timing and diarization into `TranscriptTiming` (seconds, string speakers).
 * They request timing or diarization only from endpoints documented to support
 * it; unknown endpoints keep a plain text request. A missing or malformed
 * timing field must never invalidate a usable transcript.
 */
export type TranscriptionAdapter = (input: TranscriptionInput) => Promise<TranscriptionOutput>;

const speakerSchema = z
	.union([z.string().trim().min(1).max(64), z.number().int().nonnegative()])
	.transform(String);

// Each entry is validated alone: one malformed entry drops only itself.
const timingEntrySchema = z
	.object({
		end: z.number().finite().nonnegative(),
		speaker: z.unknown().optional(),
		speaker_id: z.unknown().optional(),
		start: z.number().finite().nonnegative(),
		text: z.string().optional(),
		word: z.string().optional(),
	})
	.refine(({ end, start }) => end >= start)
	.transform(({ end, speaker, speaker_id: speakerId, start, text, word }) => {
		const parsedSpeaker = speakerSchema.safeParse(speaker ?? speakerId);
		return {
			end,
			start,
			// Providers prefix words and segments with their separating space.
			text: (word ?? text)?.trim(),
			...(parsedSpeaker.success ? { speaker: parsedSpeaker.data } : {}),
		};
	});

const parseTimingEntries = (entries: unknown): TranscriptTiming[] | undefined => {
	if (!Array.isArray(entries)) {
		return undefined;
	}
	const parsed: TranscriptTiming[] = [];
	for (const entry of entries) {
		const result = timingEntrySchema.safeParse(entry);
		if (result.success && result.data.text) {
			parsed.push({ ...result.data, text: result.data.text });
		}
	}
	return parsed.length > 0 ? parsed : undefined;
};

/**
 * Selects known timing fields from an OpenAI-style `verbose_json` body
 * (`words[].word`, `segments[].text`) including Mistral's `speaker_id`.
 * `wordSegments` marks endpoints (Mistral) that return requested word timing
 * as text-bearing `segments`.
 */
export const extractTranscriptTiming = (
	body: unknown,
	{ wordSegments = false }: { wordSegments?: boolean } = {},
): Pick<TranscriptionOutput, "durationSeconds" | "language" | "segments" | "words"> => {
	if (!body || typeof body !== "object") {
		return {};
	}
	const record = body as Record<string, unknown>;
	const segments = parseTimingEntries(record.segments);
	const words = parseTimingEntries(record.words) ?? (wordSegments ? segments : undefined);
	const duration = z.number().finite().nonnegative().safeParse(record.duration);
	const language = z.string().trim().min(1).max(32).safeParse(record.language);
	return {
		...(duration.success ? { durationSeconds: duration.data } : {}),
		...(language.success ? { language: language.data } : {}),
		...(segments ? { segments } : {}),
		...(words ? { words } : {}),
	};
};

export const requireTranscriptText = (value: unknown, errorMessage: string): string => {
	const text = typeof value === "string" ? value.trim() : "";
	if (!text) {
		throw new Error(errorMessage);
	}
	return text;
};

/**
 * Real-time speech-to-text: the server opens a provider session and the
 * browser streams the microphone to `websocketUrl` while recording, so audio
 * never passes through MDScribe. `end` releases the session.
 */
export interface LiveTranscriptionAdapter {
	/** Deletes what a session left at the provider, for providers that keep any. */
	end?: (sessionId: string) => Promise<void>;
	/** What the browser streams: the recorder's chunks, or 16 kHz PCM16. */
	input: LiveStreamInput;
	start: () => Promise<LiveSession>;
}
