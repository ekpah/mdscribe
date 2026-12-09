import { createOpenAI } from "@ai-sdk/openai";
import { experimental_transcribe as transcribe } from "ai";

import type { TranscriptTiming } from "@/plugins/audio/transcription-types";

import type { TranscriptionAdapter } from "../adapter";

export const isOpenAITranscriptionModel = (modelId: string): boolean => {
	const id = modelId.toLowerCase();
	return id === "whisper-1" || id.includes("transcribe") || id.includes("transcription");
};

/**
 * Native OpenAI through the AI SDK. Only `whisper-1` supports word timing;
 * the AI SDK requests `json` (no timing) for the gpt-4o transcribe models.
 * The SDK reports words as `segments` when only word timing was requested.
 */
export const createOpenAITranscriptionAdapter = ({
	apiKey,
	modelId,
}: {
	apiKey: string | undefined;
	modelId: string;
}): TranscriptionAdapter => {
	const provider = createOpenAI({ apiKey: apiKey ?? "" });
	const transcriptionModel = provider.transcription(
		modelId as Parameters<typeof provider.transcription>[0],
	);
	const wordTiming = modelId === "whisper-1";
	return async ({ data }) => {
		const result = await transcribe({
			audio: data,
			model: transcriptionModel,
			...(wordTiming ? { providerOptions: { openai: { timestampGranularities: ["word"] } } } : {}),
		});
		// Older SDK results and test doubles may omit segments.
		const timing: TranscriptTiming[] = (result.segments ?? [])
			.filter(({ endSecond, startSecond }) => startSecond >= 0 && endSecond >= startSecond)
			.map(({ endSecond, startSecond, text }) => ({ end: endSecond, start: startSecond, text }));
		const isWordTiming = timing.length > 0 && timing.every(({ text }) => !/\s/u.test(text.trim()));
		return {
			...(result.durationInSeconds === undefined
				? {}
				: { durationSeconds: result.durationInSeconds }),
			...(result.language ? { language: result.language } : {}),
			...(timing.length > 0 ? { [isWordTiming ? "words" : "segments"]: timing } : {}),
			providerMetadata: (result as { providerMetadata?: Record<string, unknown> }).providerMetadata,
			text: result.text.trim(),
			usage: (result as { usage?: unknown }).usage,
		};
	};
};
