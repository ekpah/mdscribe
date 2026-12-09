/** Speech models work at 16 kHz; higher rates only enlarge the upload. */
const TRANSCRIPTION_SAMPLE_RATE = 16_000;

/**
 * Converts a browser recording into a 16 kHz mono PCM WAV for speech-to-text
 * endpoints that reject WebM/MP4. Decoding happens directly at 16 kHz, so a
 * one-hour recording needs about 230 MB of memory per channel instead of 700 MB.
 */
export const createTranscriptionWav = async (blob: Blob): Promise<Blob> => {
	const context = new OfflineAudioContext(1, 1, TRANSCRIPTION_SAMPLE_RATE);
	const decoded = await context.decodeAudioData(await blob.arrayBuffer());
	const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
		decoded.getChannelData(channel),
	);
	const frameCount = decoded.length;
	const dataSize = frameCount * 2;
	const view = new DataView(new ArrayBuffer(44 + dataSize));
	const writeAscii = (offset: number, value: string) => {
		for (const [index, character] of [...value].entries()) {
			view.setUint8(offset + index, character.codePointAt(0) ?? 0);
		}
	};
	writeAscii(0, "RIFF");
	view.setUint32(4, 36 + dataSize, true);
	writeAscii(8, "WAVE");
	writeAscii(12, "fmt ");
	view.setUint32(16, 16, true);
	// PCM, mono, 16-bit.
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, decoded.sampleRate, true);
	view.setUint32(28, decoded.sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeAscii(36, "data");
	view.setUint32(40, dataSize, true);
	for (let frame = 0; frame < frameCount; frame += 1) {
		let sample = 0;
		for (const channel of channels) {
			sample += channel[frame] ?? 0;
		}
		const mono = Math.max(-1, Math.min(1, sample / channels.length));
		view.setInt16(44 + frame * 2, mono < 0 ? mono * 0x80_00 : mono * 0x7f_ff, true);
	}
	return new Blob([view], { type: "audio/wav" });
};
