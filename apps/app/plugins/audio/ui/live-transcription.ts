"use client";

import { orpc } from "@/lib/orpc";
import { openLiveStream, PCM16_SAMPLE_RATE } from "@/plugins/audio/live";
import type { LiveStream, LiveStreamInput } from "@/plugins/audio/live";
import type { TranscriptionResult } from "@/plugins/audio/transcription-types";

import { capturePcm16 } from "./pcm-capture";

/** The last words arrive seconds after the audio; this allows for slow networks. */
const FINISH_TIMEOUT_MS = 60_000;

export interface LiveTranscription {
	/** Recorder chunks in order, from the first; used when the model takes the recording. */
	send: (chunk: Blob) => void;
	/**
	 * The transcript once the recording stopped. Rejects when the session failed
	 * at any point; the caller then transcribes the whole recording instead.
	 */
	finish: () => Promise<TranscriptionResult>;
	/** Abandons the session, for a removed recording or a new case. */
	close: () => void;
}

/**
 * Transcribes a recording while it is made with the configured realtime
 * model: the server opens a provider session, and this browser streams the
 * microphone straight to it, as recorder chunks or as PCM16 depending on
 * the model. MDScribe never receives the audio.
 */
export const startLiveTranscription = ({
	input,
	onText,
	stream: microphone,
}: {
	input: LiveStreamInput;
	onText?: (text: string) => void;
	stream: MediaStream;
}): LiveTranscription => {
	// Audio captured before the session is open; null once it is sent on.
	let pending: (Blob | Uint8Array<ArrayBuffer>)[] | null = [];
	let stream: LiveStream | null = null;
	let closed = false;
	const push = (chunk: Blob | Uint8Array<ArrayBuffer>) => {
		if (pending) {
			pending.push(chunk);
		} else {
			stream?.send(chunk);
		}
	};
	// PCM is tapped from the first moment, so the session's setup loses nothing.
	const capture = input === "pcm16" ? capturePcm16(microphone, PCM16_SAMPLE_RATE, push) : null;
	const stopCapture = async () => {
		try {
			(await capture)?.();
		} catch {
			// Capture never started; `opened` reports it.
		}
	};
	const session = orpc.scribe.startLiveTranscription.call();
	let ended: Promise<void> | null = null;
	// Once: the server records the session's length and releases it.
	const end = () => {
		ended ??= (async () => {
			try {
				const { id } = await session;
				await orpc.scribe.endLiveTranscription.call({ id });
			} catch {
				// The session never started; nothing to release.
			}
		})();
	};
	const opened = (async () => {
		const [started] = await Promise.all([session, capture]);
		if (closed) {
			throw new Error("Live-Transkription abgebrochen.");
		}
		stream = openLiveStream(started, { onText });
		for (const chunk of pending ?? []) {
			stream.send(chunk);
		}
		pending = null;
		return stream;
	})();
	// Failures surface in `finish`; until then nobody awaits the session. A
	// session that never opened stops buffering audio for it right away.
	opened.catch(() => {
		pending = null;
		void stopCapture();
	});

	return {
		close: () => {
			closed = true;
			void stopCapture();
			stream?.close();
			end();
		},
		finish: async () => {
			try {
				await stopCapture();
				const openStream = await opened;
				const { transcription } = await openStream.finish(FINISH_TIMEOUT_MS);
				if (!transcription.text) {
					throw new Error("Die Live-Transkription lieferte keinen Text.");
				}
				return { ...transcription, backend: "stt" };
			} finally {
				end();
			}
		},
		send: (chunk) => {
			if (input === "recording") {
				push(chunk);
			}
		},
	};
};
