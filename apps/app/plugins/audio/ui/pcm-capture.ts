"use client";

/** Hands each rendered block of the first input channel to the main thread. */
const PCM_TAP_WORKLET = `class PcmTap extends AudioWorkletProcessor {
	process(inputs) {
		const channel = inputs[0]?.[0];
		if (channel) this.port.postMessage(channel.slice(0));
		return true;
	}
}
registerProcessor("pcm-tap", PcmTap);`;

/** 250 ms per chunk, as realtime speech APIs recommend. */
const CHUNK_SECONDS = 0.25;

/**
 * Taps a microphone stream as mono 16-bit PCM at `sampleRate`, for realtime
 * models that take raw audio, alongside the MediaRecorder that keeps the
 * recording. The context runs at the device rate (Firefox cannot connect a
 * microphone to a context at another rate), and blocks are averaged down.
 * Resolves with a function that sends the rest and stops.
 */
export const capturePcm16 = async (
	stream: MediaStream,
	sampleRate: number,
	onChunk: (pcm: Uint8Array<ArrayBuffer>) => void,
): Promise<() => void> => {
	const context = new AudioContext();
	const moduleUrl = URL.createObjectURL(new Blob([PCM_TAP_WORKLET], { type: "text/javascript" }));
	try {
		await context.audioWorklet.addModule(moduleUrl);
	} finally {
		URL.revokeObjectURL(moduleUrl);
	}
	await context.resume();
	const source = context.createMediaStreamSource(stream);
	const tap = new AudioWorkletNode(context, "pcm-tap");
	const chunkSamples = Math.round(sampleRate * CHUNK_SECONDS);
	const ratio = context.sampleRate / sampleRate;
	let chunk = new Int16Array(chunkSamples);
	let filled = 0;
	let sum = 0;
	let count = 0;
	let budget = ratio;
	const emit = () => {
		if (filled > 0) {
			onChunk(new Uint8Array(chunk.buffer, 0, filled * 2));
			chunk = new Int16Array(chunkSamples);
			filled = 0;
		}
	};
	tap.port.addEventListener("message", ({ data }: MessageEvent<Float32Array>) => {
		for (const sample of data) {
			sum += sample;
			count += 1;
			budget -= 1;
			if (budget <= 0) {
				const value = Math.max(-1, Math.min(1, sum / count));
				chunk[filled] = value < 0 ? value * 0x80_00 : value * 0x7f_ff;
				filled += 1;
				sum = 0;
				count = 0;
				budget += ratio;
				if (filled === chunkSamples) {
					emit();
				}
			}
		}
	});
	tap.port.start();
	source.connect(tap);
	// The tap writes no output; the connection only keeps it rendering.
	tap.connect(context.destination);
	// Stopping twice is harmless: a failed session and `finish` both stop.
	let stopped = false;
	return () => {
		if (stopped) {
			return;
		}
		stopped = true;
		emit();
		source.disconnect();
		tap.disconnect();
		void context.close();
	};
};
