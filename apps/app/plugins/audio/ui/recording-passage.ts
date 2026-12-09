"use client";

import { locateTranscriptQuote } from "@/plugins/audio/transcript-quote";
import type { TranscriptionResult } from "@/plugins/audio/transcription-types";

/** Where a cited passage lies in its recording; times are seconds. */
export interface RecordingPassage {
	blob: Blob;
	end: number;
	start: number;
}

/** Keeps a little audio around the words, which ASR timing cuts tightly. */
const PADDING_SECONDS = 0.3;

/**
 * Finds a quote from the recording's transcript in its word timing, so a
 * citation can play the passage. Null without timing or a plausible match.
 */
export const findRecordingPassage = (
	recording: { blob: Blob; transcription?: TranscriptionResult } | undefined,
	quote: string | undefined,
): RecordingPassage | null => {
	const match =
		recording?.transcription && quote?.trim()
			? locateTranscriptQuote(recording.transcription, quote)
			: null;
	return recording && match
		? {
				blob: recording.blob,
				end: match.end + PADDING_SECONDS,
				start: Math.max(0, match.start - PADDING_SECONDS),
			}
		: null;
};

// Browser recordings often lack seek metadata, so playback uses decoded audio.
const decoded = new WeakMap<Blob, Promise<AudioBuffer>>();
let context: AudioContext | null = null;

const decode = (blob: Blob): Promise<AudioBuffer> => {
	let buffer = decoded.get(blob);
	if (!buffer) {
		context ??= new AudioContext();
		const audioContext = context;
		buffer = (async () => audioContext.decodeAudioData(await blob.arrayBuffer()))();
		decoded.set(blob, buffer);
		buffer.catch(() => decoded.delete(blob));
	}
	return buffer;
};

/** Plays the passage; resolves with a function that stops it early. */
export const playRecordingPassage = async (
	passage: RecordingPassage,
	onEnded?: () => void,
): Promise<() => void> => {
	const buffer = await decode(passage.blob);
	const audioContext = context ?? new AudioContext();
	await audioContext.resume();
	const source = audioContext.createBufferSource();
	source.buffer = buffer;
	source.connect(audioContext.destination);
	source.addEventListener("ended", () => onEnded?.());
	const start = Math.min(passage.start, buffer.duration);
	source.start(0, start, Math.max(0, Math.min(passage.end, buffer.duration) - start));
	return () => {
		try {
			source.stop();
		} catch {
			// Already ended.
		}
	};
};
