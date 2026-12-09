import { z } from "zod";

import { normalizeOpenAICompatibleBaseUrl } from "@/lib/openai-compatible";
import type { LiveSession } from "@/plugins/audio/live";

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Mistral's realtime models (`voxtral-mini-transcribe-realtime-2602`,
 * `voxtral-mini-transcribe-realtime-3`, …) on Mistral's own API, configured
 * as an OpenAI-compatible provider. They only stream; Mistral does not
 * document them for file uploads.
 */
export const isMistralRealtimeModel = ({
	baseUrl,
	modelId,
	protocol,
}: {
	baseUrl: string | null;
	modelId: string;
	protocol: string;
}): boolean => {
	if (protocol !== "openai-compatible" || !baseUrl) {
		return false;
	}
	try {
		return (
			new URL(baseUrl).hostname === "api.mistral.ai" &&
			/^voxtral-mini(?:-transcribe)?-realtime(?:-|$)/u.test(modelId)
		);
	} catch {
		return false;
	}
};

/**
 * Mints a short-lived `rt_` token for one model; the browser passes it as a
 * WebSocket subprotocol, since it cannot set headers. The API key stays on
 * the server, and nothing is stored that would need deleting afterwards.
 */
export const startMistralRealtimeSession = async ({
	apiKey,
	baseUrl,
	modelId,
}: {
	apiKey: string | undefined;
	baseUrl: string;
	modelId: string;
}): Promise<LiveSession> => {
	const apiBase = normalizeOpenAICompatibleBaseUrl(baseUrl);
	const response = await fetch(`${apiBase}/client/sessions`, {
		body: JSON.stringify({ model: modelId, purpose: "realtime" }),
		headers: { Authorization: `Bearer ${apiKey ?? ""}`, "Content-Type": "application/json" },
		method: "POST",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Mistral-Sitzung fehlgeschlagen: HTTP ${response.status}`);
	}
	const { client_secret: secret } = z
		.object({ client_secret: z.object({ value: z.string().min(1) }) })
		.parse(await response.json());
	const url = new URL(`${apiBase}/audio/transcriptions/realtime`);
	url.protocol = "wss:";
	url.searchParams.set("model", modelId);
	return { protocol: "mistral", token: secret.value, websocketUrl: url.href };
};
