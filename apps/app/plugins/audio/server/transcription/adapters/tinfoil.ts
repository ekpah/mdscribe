import { TinfoilAI, toFile } from "tinfoil";

import { extractTranscriptTiming, requireTranscriptText } from "../adapter";
import type { TranscriptionAdapter } from "../adapter";

const tinfoilTranscriptionClientCache = new Map<string, TinfoilAI>();

const getTinfoilTranscriptionClient = (
	apiKey: string | undefined,
	baseUrl: string | null,
): TinfoilAI => {
	const cacheKey = `${apiKey ?? ""}:${baseUrl ?? ""}`;
	const cached = tinfoilTranscriptionClientCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const client = new TinfoilAI({
		apiKey: apiKey ?? "",
		...(baseUrl ? { baseURL: baseUrl } : {}),
	});
	tinfoilTranscriptionClientCache.set(cacheKey, client);
	return client;
};

/** Tinfoil's attested client; operator clients are cached, BYOK clients are not. */
export const createTinfoilTranscriptionAdapter =
	({
		apiKey,
		baseUrl,
		isUserCredential,
		modelId,
	}: {
		apiKey: string | undefined;
		baseUrl: string | null;
		isUserCredential: boolean;
		modelId: string;
	}): TranscriptionAdapter =>
	async ({ data, filename, mediaType }) => {
		const client = isUserCredential
			? new TinfoilAI({
					apiKey: apiKey ?? "",
					...(baseUrl ? { baseURL: baseUrl } : {}),
				})
			: getTinfoilTranscriptionClient(apiKey, baseUrl);
		const file = await toFile(data, filename, { type: mediaType });
		const result = await client.audio.transcriptions.create({
			file,
			model: modelId,
		});
		return {
			...extractTranscriptTiming(result),
			text: requireTranscriptText(result.text, "Tinfoil-Transkription lieferte keinen Text."),
		};
	};
