import { z } from "zod";

import type { TranscriptTiming } from "../transcription-types";
import { openLiveSocket, PCM16_SAMPLE_RATE } from "./socket";
import type { LiveStream, LiveStreamOptions } from "./socket";

const segmentSchema = z
	.object({
		end: z.number().nonnegative(),
		speaker_id: z.union([z.string(), z.number()]).nullish(),
		start: z.number().nonnegative(),
		text: z.string(),
	})
	.refine(({ end, start }) => end >= start);

const toSegment = (value: unknown): TranscriptTiming[] => {
	const parsed = segmentSchema.safeParse(value);
	if (!(parsed.success && parsed.data.text.trim())) {
		return [];
	}
	const { end, speaker_id: speaker, start, text } = parsed.data;
	return [
		{
			end,
			start,
			text: text.trim(),
			...(speaker === null || speaker === undefined ? {} : { speaker: String(speaker) }),
		},
	];
};

const toBase64 = (bytes: Uint8Array): string => {
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 0x80_00) {
		binary += String.fromCodePoint(...bytes.subarray(offset, offset + 0x80_00));
	}
	return btoa(binary);
};

/**
 * Mistral realtime transcription (`voxtral-mini-transcribe-realtime-*`): the
 * short-lived `rt_` token goes in the WebSocket subprotocols, PCM16 audio in
 * `input_audio.append` messages, and text streams back as deltas within
 * about half a second. Realtime models do not diarize; segment timing is kept
 * when the final `transcription.done` carries it.
 */
export const openMistralStream = (
	url: string,
	token: string,
	{ onText }: LiveStreamOptions = {},
): LiveStream => {
	let text = "";
	let segments: TranscriptTiming[] = [];
	return openLiveSocket({
		encode: (chunk) => {
			if (!(chunk instanceof Uint8Array)) {
				throw new TypeError("Mistral erwartet PCM-Audio.");
			}
			return JSON.stringify({ audio: toBase64(chunk), type: "input_audio.append" });
		},
		input: "pcm16",
		onMessage: (message, controls) => {
			switch (message.type) {
				case "session.created": {
					controls.sendRaw(
						JSON.stringify({
							session: {
								audio_format: { encoding: "pcm_s16le", sample_rate: PCM16_SAMPLE_RATE },
							},
							type: "session.update",
						}),
					);
					controls.ready();
					break;
				}
				case "transcription.text.delta": {
					text += typeof message.text === "string" ? message.text : "";
					onText?.(text.trim());
					break;
				}
				case "transcription.segment": {
					segments.push(...toSegment(message));
					break;
				}
				case "transcription.done": {
					if (typeof message.text === "string" && message.text.trim()) {
						({ text } = message);
					}
					if (Array.isArray(message.segments)) {
						segments = message.segments.flatMap(toSegment);
					}
					controls.done();
					break;
				}
				case "error": {
					// Error details may hold patient data.
					controls.fail("Mistral-Transkription fehlgeschlagen (error).");
					break;
				}
				default: {
					// session.updated, transcription.language and turn events.
					break;
				}
			}
		},
		onOpen: () => {
			// Mistral opens with `session.created`.
		},
		protocols: ["realtime", token],
		result: () => ({
			transcription: {
				language: "de",
				...(segments.length > 0 ? { segments } : {}),
				text: text.trim(),
			},
		}),
		startFinishing: (controls) => {
			controls.sendRaw(JSON.stringify({ type: "input_audio.flush" }));
			controls.sendRaw(JSON.stringify({ type: "input_audio.end" }));
		},
		url,
	});
};
