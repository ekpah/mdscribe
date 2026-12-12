import { normalizeProviderBaseUrl } from "@/lib/openai-compatible";
import type { TranscriptionServiceProvider } from "@/providers/types";

import {
	callCortiApi,
	CORTI_DEFAULT_BASE_URL,
	createCortiTranscriptionAdapter,
	endCortiStream,
	parseCortiConnection,
	startCortiStream,
} from "./server";

/**
 * Corti speech-to-text for medical dictation. The OAuth client ID is a
 * provider option and the client secret is the encrypted key; the region
 * comes from the base URL.
 */
export const cortiProvider: TranscriptionServiceProvider = {
	apiKey: { label: "Client-Secret", placeholder: "", required: true },
	baseUrl: {
		default: CORTI_DEFAULT_BASE_URL,
		normalize: (url) => normalizeProviderBaseUrl(url).replace(/\/+$/u, ""),
		placeholder: CORTI_DEFAULT_BASE_URL,
	},
	/** Checks the client credentials and API access with a token and one listing call. */
	check: async (connection) => {
		try {
			await callCortiApi(parseCortiConnection(connection), "/interactions?pageSize=1");
		} catch (error: unknown) {
			throw new Error(
				`Corti-Prüfung fehlgeschlagen: ${error instanceof Error ? error.message : "unbekannter Fehler"}`,
				{ cause: error },
			);
		}
	},
	createTranscriptionAdapter: createCortiTranscriptionAdapter,
	description: "Corti Speech-to-Text (medizinisches Diktat)",
	hint: "Die Region ergibt sich aus der Base URL (eu oder us). Jede Aufnahme wird nach der Transkription bei Corti gelöscht.",
	kind: "transcription",
	label: "Corti Speech-to-Text",
	live: {
		end: (connection, sessionId) => endCortiStream(parseCortiConnection(connection), sessionId),
		input: "recording",
		start: async (connection) => {
			const { interactionId, websocketUrl } = await startCortiStream(
				parseCortiConnection(connection),
			);
			return { protocol: "corti", sessionId: interactionId, websocketUrl };
		},
	},
	model: { displayName: "Corti Speech-to-Text (Deutsch, Sprecher)", id: "corti-transcripts" },
	options: [{ hint: "API-Client aus der Corti Console.", key: "clientId", label: "Client-ID" }],
	protocol: "corti",
	seed: (read) => {
		const clientId = read("CORTI_CLIENT_ID");
		const apiKey = read("CORTI_CLIENT_SECRET");
		if (!(clientId && apiKey)) {
			return null;
		}
		return {
			apiKey,
			baseUrl: `https://api.${read("CORTI_ENVIRONMENT") ?? "eu"}.corti.app/v2`,
			name: "Corti",
			options: { clientId },
		};
	},
};
