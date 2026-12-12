import { z } from "zod";

import { openLiveSocket } from "@/plugins/audio/live/socket";
import type { LiveStream, LiveStreamOptions } from "@/plugins/audio/live/socket";
import { joinUnitTexts } from "@/plugins/audio/transcript-format";
import type { TranscriptTiming, TranscriptionResult } from "@/plugins/audio/transcription-types";

/**
 * First message of every Corti `/streams` session, from the browser while
 * recording and from the server for uploads. `retentionPolicy: "none"` makes
 * Corti return transcripts without storing audio or text.
 */
const CORTI_STREAM_CONFIGURATION = {
	mode: { outputLocale: "de", type: "transcription" },
	retentionPolicy: "none",
	transcription: { diarize: true, primaryLanguage: "de", wordLevel: { enabled: true } },
} as const;

const segmentSchema = z.object({
	speakerId: z.number().int(),
	time: z.object({ end: z.number().nonnegative(), start: z.number().nonnegative() }),
	transcript: z.string(),
});

type Segment = z.infer<typeof segmentSchema>;

/** Words become timed units sorted by time; `-1` means no diarized speaker. */
const toWords = (segments: Segment[]): TranscriptTiming[] =>
	segments
		.filter(({ time, transcript }) => time.end >= time.start && transcript.trim())
		.toSorted((a, b) => a.time.start - b.time.start || a.time.end - b.time.end)
		.map(({ speakerId, time, transcript }) => ({
			end: time.end,
			start: time.start,
			text: transcript.trim(),
			...(speakerId >= 0 ? { speaker: String(speakerId) } : {}),
		}));

/** The adapter result for finished stream words; empty text when nothing was said. */
const toCortiTranscription = (words: TranscriptTiming[]): Omit<TranscriptionResult, "backend"> => ({
	...(words.length > 0 ? { words } : {}),
	language: "de",
	text: joinUnitTexts(words),
});

/**
 * Corti `/streams`: config, then the recorder's chunks as binary frames,
 * `flush` so the last words return, then `end`. Corti returns final words
 * with timing and speakers in batches; the token is in the URL.
 */
export const openCortiStream = (url: string, { onText }: LiveStreamOptions = {}): LiveStream => {
	const segments: Segment[] = [];
	let credits: number | undefined;
	return openLiveSocket({
		encode: (chunk) => chunk,
		input: "recording",
		onMessage: (message, controls) => {
			switch (message.type) {
				case "CONFIG_ACCEPTED": {
					controls.ready();
					break;
				}
				case "transcript": {
					const data = Array.isArray(message.data) ? (message.data as unknown[]) : [];
					for (const segment of data) {
						const result = segmentSchema.safeParse(segment);
						if (result.success) {
							segments.push(result.data);
						}
					}
					onText?.(joinUnitTexts(toWords(segments)));
					break;
				}
				case "flushed": {
					controls.sendRaw(JSON.stringify({ type: "end" }));
					break;
				}
				case "usage": {
					credits = typeof message.credits === "number" ? message.credits : undefined;
					break;
				}
				case "ENDED": {
					controls.done();
					break;
				}
				case "delta_usage": {
					break;
				}
				default: {
					// CONFIG_DENIED, CONFIG_TIMEOUT, error: details may hold patient data.
					controls.fail(`Corti-Transkription fehlgeschlagen (${message.type}).`);
				}
			}
		},
		onOpen: (controls) =>
			controls.sendRaw(
				JSON.stringify({ configuration: CORTI_STREAM_CONFIGURATION, type: "config" }),
			),
		result: () => ({ credits, transcription: toCortiTranscription(toWords(segments)) }),
		startFinishing: (controls) => controls.sendRaw(JSON.stringify({ type: "flush" })),
		url,
	});
};
