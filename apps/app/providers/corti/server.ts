import { z } from "zod";

import { requireTranscriptText } from "@/plugins/audio/server/transcription/adapter";
import type { TranscriptionAdapter } from "@/plugins/audio/server/transcription/adapter";

import { openCortiStream } from "./live";

export const CORTI_DEFAULT_BASE_URL = "https://api.eu.corti.app/v2";

/** All Corti API customers share this identity realm. */
const CORTI_TENANT = "base";
const REQUEST_TIMEOUT_MS = 60_000;
const TOKEN_REFRESH_MARGIN_MS = 30_000;

export interface CortiConnection {
	apiBaseUrl: string;
	clientId: string;
	clientSecret: string;
	tokenUrl: string;
}

/**
 * Like Workers AI's account ID, the client ID is kept in provider options and
 * only the client secret is the encrypted key. The environment (`eu`, `us`)
 * comes from the base URL, `https://api.<environment>.corti.app/v2`.
 */
export const parseCortiConnection = ({
	apiKey,
	baseUrl,
	options,
}: {
	apiKey?: string;
	baseUrl: string | null;
	options?: Record<string, string>;
}): CortiConnection => {
	const clientId = options?.clientId?.trim() ?? "";
	const clientSecret = apiKey?.trim() ?? "";
	if (!(clientId && clientSecret)) {
		throw new Error("Corti benötigt Client-ID und Client-Secret.");
	}
	const url = new URL(baseUrl || CORTI_DEFAULT_BASE_URL);
	const environment = /^api\.([a-z0-9-]+)\.corti\.app$/u.exec(url.hostname)?.[1];
	if (url.protocol !== "https:" || !environment) {
		throw new Error("Corti-Base-URL muss https://api.<Region>.corti.app/v2 sein.");
	}
	return {
		apiBaseUrl: `${url.origin}/v2`,
		clientId,
		clientSecret,
		tokenUrl: `https://auth.${environment}.corti.app/realms/${CORTI_TENANT}/protocol/openid-connect/token`,
	};
};

const tokenResponseSchema = z.object({
	access_token: z.string().min(1),
	expires_in: z.number().positive(),
});

interface CortiToken {
	expiresAt: number;
	token: string;
}

/** "streams" tokens are refused by the REST API, so they may go to the browser. */
type CortiTokenScope = "api" | "streams";

const tokenCache = new Map<string, Promise<CortiToken>>();

const requestAccessToken = async (
	connection: CortiConnection,
	scope: CortiTokenScope,
): Promise<CortiToken> => {
	const response = await fetch(connection.tokenUrl, {
		body: new URLSearchParams({
			client_id: connection.clientId,
			client_secret: connection.clientSecret,
			grant_type: "client_credentials",
			scope: scope === "streams" ? "openid streams" : "openid",
		}),
		method: "POST",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Corti-Anmeldung fehlgeschlagen: HTTP ${response.status}`);
	}
	const { access_token: token, expires_in: expiresIn } = tokenResponseSchema.parse(
		await response.json(),
	);
	return { expiresAt: Date.now() + expiresIn * 1000 - TOKEN_REFRESH_MARGIN_MS, token };
};

/** Client-credentials token per scope, cached until shortly before expiry. */
const getCortiAccessToken = async (
	connection: CortiConnection,
	scope: CortiTokenScope = "api",
): Promise<string> => {
	const cacheKey = [connection.tokenUrl, connection.clientId, connection.clientSecret, scope].join(
		"\u0000",
	);
	const cached = tokenCache.get(cacheKey);
	if (cached) {
		const { expiresAt, token } = await cached.catch(() => ({ expiresAt: 0, token: "" }));
		if (expiresAt > Date.now()) {
			return token;
		}
	}
	const request = requestAccessToken(connection, scope);
	tokenCache.set(cacheKey, request);
	try {
		const { token } = await request;
		return token;
	} catch (error: unknown) {
		tokenCache.delete(cacheKey);
		throw error;
	}
};

/** Authenticated JSON request against the Corti API; null for empty bodies. */
export const callCortiApi = async (
	connection: CortiConnection,
	path: string,
	init: RequestInit = {},
): Promise<unknown> => {
	const response = await fetch(`${connection.apiBaseUrl}${path}`, {
		...init,
		headers: {
			Authorization: `Bearer ${await getCortiAccessToken(connection)}`,
			"Tenant-Name": CORTI_TENANT,
			...(typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
			...init.headers,
		},
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Corti-Anfrage fehlgeschlagen: HTTP ${response.status}`);
	}
	const text = await response.text();
	return text ? JSON.parse(text) : null;
};

/** Corti recommends chunks of 250–500 ms and accepts at most 64 000 bytes. */
const AUDIO_CHUNK_BYTES = 32_000;
/** A stream may run 4 hours; 15 minutes covers hours of audio sent at full speed. */
const TRANSCRIPT_DEADLINE_MS = 15 * 60_000;

/**
 * Deletes a stream's interaction. It holds only a random encounter ID, but an
 * interaction left behind is still visible to the Corti account.
 */
export const endCortiStream = async (connection: CortiConnection, interactionId: string) => {
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		try {
			await callCortiApi(connection, `/interactions/${encodeURIComponent(interactionId)}`, {
				method: "DELETE",
			});
			return;
		} catch (error: unknown) {
			if (attempt === 2) {
				// Only the ID is logged; it lets an operator delete the leftover data.
				console.error(`Corti interaction ${interactionId} could not be deleted:`, error);
			}
		}
	}
};

/**
 * Opens a Corti `/streams` session: an interaction with a random encounter ID
 * and its WebSocket URL with a token limited to streams, which Corti refuses
 * on its REST API. That URL may go to the browser, which then streams the
 * microphone directly while recording. End it with `endCortiStream`.
 */
export const startCortiStream = async (
	connection: CortiConnection,
): Promise<{ interactionId: string; websocketUrl: string }> => {
	const { interactionId, websocketUrl } = z
		.object({ interactionId: z.string().min(1), websocketUrl: z.url() })
		.parse(
			await callCortiApi(connection, "/interactions", {
				body: JSON.stringify({
					encounter: {
						identifier: crypto.randomUUID(),
						status: "planned",
						type: "first_consultation",
					},
				}),
				method: "POST",
			}),
		);
	try {
		// The token goes in the URL, so the URL must point at the API host.
		const url = new URL(websocketUrl);
		if (url.protocol !== "wss:" || url.host !== new URL(connection.apiBaseUrl).host) {
			throw new Error("Corti lieferte eine unerwartete Stream-Adresse.");
		}
		url.searchParams.set("token", `Bearer ${await getCortiAccessToken(connection, "streams")}`);
		return { interactionId, websocketUrl: url.href };
	} catch (error: unknown) {
		await endCortiStream(connection, interactionId);
		throw error;
	}
};

/**
 * Corti `/streams` with `retentionPolicy: "none"`, Corti's only speech-to-text
 * path that stores neither recording nor transcript, for a whole recording:
 * restored recordings and live streams that failed. Live dictation streams
 * from the browser instead (`startCortiStream`).
 *
 * Formatting keeps Corti's defaults (numerals above nine, abbreviated units).
 */
export const createCortiTranscriptionAdapter =
	(credentials: Parameters<typeof parseCortiConnection>[0]): TranscriptionAdapter =>
	async ({ data }) => {
		const connection = parseCortiConnection(credentials);
		const { interactionId, websocketUrl } = await startCortiStream(connection);
		try {
			const stream = openCortiStream(websocketUrl);
			for (let offset = 0; offset < data.length; offset += AUDIO_CHUNK_BYTES) {
				stream.send(new Uint8Array(data.subarray(offset, offset + AUDIO_CHUNK_BYTES)));
			}
			const { credits, transcription } = await stream.finish(TRANSCRIPT_DEADLINE_MS);
			return {
				...transcription,
				text: requireTranscriptText(
					transcription.text,
					"Corti-Transkription lieferte keinen Text.",
				),
				usage: credits === undefined ? undefined : { creditsConsumed: credits },
			};
		} finally {
			await endCortiStream(connection, interactionId);
		}
	};
