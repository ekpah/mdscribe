/* oxlint-disable promise/avoid-new -- A WebSocket session is event-based; it is wrapped once here. */
import { z } from "zod";

import type { TranscriptionResult } from "../transcription-types";

/**
 * A real-time transcription session the server opened for one recording.
 * The browser connects to `websocketUrl` itself, so audio never passes
 * through MDScribe. `sessionId` names provider state to delete afterwards.
 */
export interface LiveSession {
	/** Selects the browser stream: `mistral`, or a service provider in `providers/live.ts`. */
	protocol: string;
	sessionId?: string;
	/** For providers that take the token outside the URL. */
	token?: string;
	websocketUrl: string;
}

/** Sample rate of `pcm16` live input: mono, 16-bit little-endian. */
export const PCM16_SAMPLE_RATE = 16_000;

/** What a live stream takes: the recorder's chunks, or 16 kHz mono PCM16. */
export type LiveStreamInput = "recording" | "pcm16";

export interface LiveStream {
	input: LiveStreamInput;
	/** Audio in recording order; queued until the provider is ready. */
	send: (chunk: Blob | Uint8Array<ArrayBuffer>) => void;
	/**
	 * Ends the audio and waits for the transcript. Rejects when the session
	 * failed at any point, so callers can transcribe the whole recording.
	 */
	finish: (
		timeoutMs: number,
	) => Promise<{ credits?: number; transcription: Omit<TranscriptionResult, "backend"> }>;
	/** Closes without waiting for the transcript; a pending `finish` rejects. */
	close: () => void;
}

export interface LiveStreamOptions {
	/** The transcript so far, whenever the provider returns more of it. */
	onText?: (text: string) => void;
}

export interface LiveSocketControls {
	/** Sends queued audio; later audio goes out directly. */
	ready: () => void;
	sendRaw: (data: string | Blob | Uint8Array<ArrayBuffer>) => void;
	/** The provider finished the transcript. */
	done: () => void;
	fail: (reason: string) => void;
}

const messageSchema = z.looseObject({ type: z.string() });

export type LiveSocketMessage = z.infer<typeof messageSchema>;

/**
 * The provider-independent part of a live stream: one WebSocket, audio queued
 * until the provider accepted its configuration, and one way to finish.
 * Providers supply the protocol: how audio is framed, what each message means
 * and how to end the audio.
 */
export const openLiveSocket = ({
	encode,
	input,
	onMessage,
	onOpen,
	protocols,
	result,
	startFinishing,
	url,
}: {
	encode: (chunk: Blob | Uint8Array<ArrayBuffer>) => string | Blob | Uint8Array<ArrayBuffer>;
	input: LiveStreamInput;
	onMessage: (message: LiveSocketMessage, controls: LiveSocketControls) => void;
	onOpen: (controls: LiveSocketControls) => void;
	protocols?: string[];
	result: () => Awaited<ReturnType<LiveStream["finish"]>>;
	startFinishing: (controls: LiveSocketControls) => void;
	url: string;
}): LiveStream => {
	let queue: (Blob | Uint8Array<ArrayBuffer>)[] | null = [];
	let failure: Error | null = null;
	let settled = false;
	let finished: Promise<void> | null = null;
	let finishing: { resolve: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
	const socket = protocols ? new WebSocket(url, protocols) : new WebSocket(url);

	const settle = (error?: Error) => {
		if (settled) {
			return;
		}
		settled = true;
		failure = error ?? null;
		socket.close();
		if (finishing) {
			clearTimeout(finishing.timer);
			finishing.resolve();
		}
	};
	const controls: LiveSocketControls = {
		done: () => settle(),
		fail: (reason) => settle(new Error(reason)),
		ready: () => {
			for (const chunk of queue ?? []) {
				socket.send(encode(chunk));
			}
			queue = null;
			if (finishing) {
				startFinishing(controls);
			}
		},
		sendRaw: (data) => socket.send(data),
	};

	socket.addEventListener("open", () => onOpen(controls));
	socket.addEventListener("message", (event) => {
		const parsed = messageSchema.safeParse(JSON.parse(String(event.data)));
		if (parsed.success) {
			onMessage(parsed.data, controls);
		}
	});
	socket.addEventListener("error", () =>
		settle(new Error("Live-Transkription: Verbindung unterbrochen.")),
	);
	socket.addEventListener("close", () =>
		settle(new Error("Live-Transkription: Verbindung vorzeitig beendet.")),
	);

	return {
		close: () => settle(new Error("Live-Transkription abgebrochen.")),
		finish: async (timeoutMs) => {
			finished ??= settled
				? Promise.resolve()
				: new Promise<void>((resolve) => {
						finishing = {
							resolve,
							timer: setTimeout(
								() => settle(new Error("Live-Transkription dauert zu lange.")),
								timeoutMs,
							),
						};
						if (queue === null) {
							startFinishing(controls);
						}
					});
			await finished;
			if (failure) {
				throw failure;
			}
			return result();
		},
		input,
		send: (chunk) => {
			if (settled || finishing) {
				return;
			}
			if (queue) {
				queue.push(chunk);
			} else {
				socket.send(encode(chunk));
			}
		},
	};
};
