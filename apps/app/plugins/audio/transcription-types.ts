/**
 * One timed transcript unit. Times are seconds from the start of the recording.
 * `speaker` is the adapter-normalized diarization label (for example "0", "A"
 * or "speaker_1"); it is only stable within one recording.
 */
export interface TranscriptTiming {
	end: number;
	speaker?: string;
	start: number;
	text: string;
}

/**
 * Shared result for every speech-to-text adapter. `text` is always the
 * provider's readable transcript. Timing and diarization are optional because
 * they depend on the model and endpoint: consumers must work with text alone.
 */
export interface TranscriptionResult {
	/** "llm" for prompted chat transcription, otherwise a dedicated STT endpoint. */
	backend: "llm" | "stt";
	durationSeconds?: number;
	language?: string;
	/** Phrase or sentence timing, possibly with speakers. */
	segments?: TranscriptTiming[];
	text: string;
	/** Word timing for citation playback, possibly with speakers. */
	words?: TranscriptTiming[];
}

/**
 * A recording transcribed before submission. Generation receives only this
 * finished, speaker-attributed text; timing stays with the client for
 * citation playback.
 */
export interface AudioTranscriptDocument {
	/**
	 * The recording's ID: citations of the transcript point back to it, so the
	 * browser can play the cited passage.
	 */
	id?: string;
	kind: "transcript";
	name: string;
	text: string;
}

export const isAudioTranscriptDocument = (value: object): value is AudioTranscriptDocument =>
	"kind" in value && value.kind === "transcript";
