import { OpenAIClient, toFile } from "tinfoil/openai";

import { getTinfoilRoute } from "@/lib/tinfoil";

import { extractTranscriptTiming, requireTranscriptText } from "../adapter";
import type { TranscriptionAdapter } from "../adapter";

/** Tinfoil's attested client: the verified route is shared, the API key is per request. */
export const createTinfoilTranscriptionAdapter =
	({
		apiKey,
		baseUrl,
		modelId,
	}: {
		apiKey: string | undefined;
		baseUrl: string | null;
		modelId: string;
	}): TranscriptionAdapter =>
	async ({ data, filename, mediaType }) => {
		const { apiPath, client: route } = await getTinfoilRoute(baseUrl);
		// tinfoil 2 no longer reads TINFOIL_API_KEY itself.
		const client = new OpenAIClient(route, {
			apiKey: apiKey || process.env.TINFOIL_API_KEY,
			apiPath,
		});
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
