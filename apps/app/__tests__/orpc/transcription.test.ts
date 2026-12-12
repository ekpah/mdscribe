import { afterEach, describe, expect, test } from "bun:test";

import { call } from "@orpc/server";
import { aiDefaults, aiModel, aiProvider, eq, usageEvent } from "@repo/database";
import type { ModelMessage } from "ai";

import { aiMockState } from "@/__tests__/preload";
import type { TestServer } from "@/__tests__/setup";
import {
	ADMIN_EMAIL,
	createTestAiDefaults,
	createTestContext,
	createTestSubscription,
	createTestTemplate,
	createTestUser,
	startTestServer,
} from "@/__tests__/setup";
import { encrypt } from "@/lib/encryption";
import { AI_SCRIBE_STT_EVENT_NAME } from "@/lib/usage-event-names";
import { USER_MESSAGES } from "@/lib/user-messages";
import { providersHandler } from "@/orpc/admin/providers";
import { prepareAgentMedia } from "@/orpc/scribe-agent/lib/prepare-media";
import { scribeStreamHandler } from "@/orpc/scribe/handlers";
import { documentInputPolicyHandler } from "@/orpc/scribe/handlers/extract-context-file";
import { fillInputsHandler } from "@/orpc/scribe/handlers/fill-inputs";
import { resolveAgentGenerationStrategy, resolveDefaultModel } from "@/orpc/scribe/providers";
import { transcribeAudioHandler } from "@/plugins/audio/server/handler";
import {
	endLiveTranscriptionHandler,
	startLiveTranscriptionHandler,
} from "@/plugins/audio/server/live";
import { decodeAudioFile, transcribeAudioRecording } from "@/plugins/audio/server/transcribe";
import { extractTranscriptTiming } from "@/plugins/audio/server/transcription/adapter";
import { formatTranscriptText } from "@/plugins/audio/transcript-format";

const audioFile = { data: Buffer.from("audio").toString("base64"), mimeType: "audio/webm" };
// Chat models on OpenRouter need a supported container, as the browser's WAV fallback provides.
const chatAudioFile = { ...audioFile, mimeType: "audio/mpeg" };
const originalFetch = globalThis.fetch;
let server: TestServer | undefined;

afterEach(async () => {
	globalThis.fetch = originalFetch;
	await server?.close();
	server = undefined;
});

/** Live Mistral shapes: word timing comes as text-bearing segments without speakers. */
const mistralWordResponse = {
	segments: [
		{ end: 0.6, speaker_id: null, start: 0, text: "Rauchen" },
		{ end: 1.1, speaker_id: null, start: 0.7, text: " Sie?" },
		{ end: 1.6, speaker_id: null, start: 1.3, text: " Ich" },
		{ end: 2.2, speaker_id: null, start: 1.7, text: " rauche." },
	],
	text: "Rauchen Sie? Ich rauche.",
};

const mistralDiarizedResponse = {
	segments: [
		{ end: 1.1, speaker_id: "speaker_1", start: 0, text: "Rauchen Sie?" },
		{ end: 2.2, speaker_id: "speaker_2", start: 1.3, text: " Ich rauche." },
	],
	text: "Rauchen Sie? Ich rauche.",
};

/** OpenRouter's normalized `verbose_json` with Azure speaker labels. */
const openRouterDiarizedResponse = {
	language: "de",
	segments: [
		{ end: 1.1, speaker: 0, start: 0, text: "Rauchen Sie?" },
		{ end: 2.2, speaker: 1, start: 1.3, text: "Ich rauche." },
	],
	text: "Rauchen Sie? Ich rauche.",
	words: [
		{ end: 0.6, speaker: 0, start: 0, word: "Rauchen" },
		{ end: 1.1, speaker: 0, start: 0.7, word: "Sie?" },
		{ end: 1.6, speaker: 1, start: 1.3, word: "Ich" },
		{ end: 2.2, speaker: 1, start: 1.7, word: "rauche." },
	],
};

const getPromptText = (options: unknown) =>
	JSON.stringify((options as { messages: ModelMessage[] }).messages);

const captureFetch = (response: unknown) => {
	const requests: { body: unknown; url: string }[] = [];
	globalThis.fetch = ((input, init) => {
		requests.push({
			body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
			url: String(input),
		});
		return Promise.resolve(Response.json(response));
	}) as typeof fetch;
	return requests;
};

/** Configures one speech-to-text model next to the default test text model. */
const setupSpeechModel = async (
	name: string,
	{
		apiKey = "test-key",
		...provider
	}: {
		apiKey?: string;
		baseUrl: string | null;
		options?: Record<string, string>;
		protocol: "corti" | "openai-compatible" | "openrouter";
	},
	modelId: string,
	defaults: Partial<typeof aiDefaults.$inferInsert> = {},
) => {
	server = await startTestServer(name);
	await createTestAiDefaults(server.db);
	const providerId = crypto.randomUUID();
	const speechModelRecordId = crypto.randomUUID();
	await server.db.insert(aiProvider).values({
		apiKey: await encrypt(apiKey),
		id: providerId,
		name: "Speech",
		...provider,
	});
	await server.db.insert(aiModel).values({
		displayName: "Speech",
		id: speechModelRecordId,
		modelId,
		providerId,
		supportsReasoning: false,
	});
	await server.db
		.update(aiDefaults)
		.set({ defaultSpeechToTextModelId: speechModelRecordId, ...defaults })
		.where(eq(aiDefaults.id, "global"));
	const { session, user } = await createTestUser(server.db);
	return { context: createTestContext({ db: server.db, session }), db: server.db, user };
};

describe("transcription adapters", () => {
	test("OpenRouter Voxtral requests word timing without a language hint", async () => {
		const { db } = await setupSpeechModel(
			"stt-openrouter-voxtral",
			{ baseUrl: null, protocol: "openrouter" },
			"mistralai/voxtral-mini-transcribe",
		);
		const requests = captureFetch({
			text: "Ich rauche.",
			words: [
				{ end: 0.4, start: 0, word: "Ich" },
				{ end: 1, start: 0.5, word: "rauche." },
			],
		});
		const selection = await resolveDefaultModel(db, "speech-to-text");
		const output = await selection.model.transcribeAudio?.({
			data: Buffer.from("audio"),
			filename: "aufnahme-1.webm",
			mediaType: "audio/webm",
		});

		expect(requests[0]?.body).toEqual({
			input_audio: { data: audioFile.data, format: "webm" },
			model: "mistralai/voxtral-mini-transcribe",
			response_format: "verbose_json",
			timestamp_granularities: ["word"],
		});
		expect(output?.words?.map(({ text }) => text)).toEqual(["Ich", "rauche."]);
	});

	test("OpenRouter MAI-Transcribe 2 diarizes from the WAV fallback", async () => {
		const { db } = await setupSpeechModel(
			"stt-openrouter-mai",
			{ baseUrl: null, protocol: "openrouter" },
			"microsoft/mai-transcribe-2",
		);
		// Azure labels phrases; OpenRouter copies the label onto each word.
		const requests = captureFetch({
			segments: [
				{ end: 1.8, speaker: 0, start: 0.1, text: "Rauchen Sie?" },
				{ end: 3.6, speaker: 1, start: 2.3, text: "Ich rauche." },
			],
			text: "Rauchen Sie?\nIch rauche.",
			words: [
				{ end: 1.2, speaker: 0, start: 0.1, word: "Rauchen" },
				{ end: 1.8, speaker: 0, start: 1.3, word: "Sie?" },
				{ end: 2.6, speaker: 1, start: 2.3, word: "Ich" },
				{ end: 3.6, speaker: 1, start: 2.7, word: "rauche." },
			],
		});
		const wav = Buffer.from("wav-audio").toString("base64");
		const selection = await resolveDefaultModel(db, "speech-to-text");
		const result = await transcribeAudioRecording({
			audio: decodeAudioFile({ ...audioFile, wavFallback: { data: wav, mimeType: "audio/wav" } }),
			index: 0,
			resolvedModel: selection.model,
		});
		// Azure rejects WebM with HTTP 400 (verified live), so the WAV copy is sent.
		expect(requests[0]?.body).toMatchObject({
			input_audio: { data: wav, format: "wav" },
			language: "de",
			provider: { options: { azure: { diarization: { enabled: true } } } },
			timestamp_granularities: ["segment", "word"],
		});
		expect(formatTranscriptText(result)).toBe("Sprecher 1: Rauchen Sie?\nSprecher 2: Ich rauche.");
	});

	test("OpenRouter models without documented timing keep the plain German request", async () => {
		const { db } = await setupSpeechModel(
			"stt-openrouter-plain",
			{ baseUrl: null, protocol: "openrouter" },
			"mistralai/voxtral-small-24b-2507",
		);
		const requests = captureFetch({ text: "Hallo" });
		const selection = await resolveDefaultModel(db, "speech-to-text");
		await transcribeAudioRecording({
			audio: decodeAudioFile(audioFile),
			index: 0,
			resolvedModel: selection.model,
		});
		expect(requests[0]?.body).toEqual({
			input_audio: { data: audioFile.data, format: "webm" },
			language: "de",
			model: "mistralai/voxtral-small-24b-2507",
		});
	});

	test("direct Mistral merges diarized segments with word timing", async () => {
		const { db } = await setupSpeechModel(
			"stt-mistral-direct",
			{ baseUrl: "https://api.mistral.ai/v1", protocol: "openai-compatible" },
			"voxtral-mini-latest",
		);
		const requests: FormData[] = [];
		globalThis.fetch = ((_input, init) => {
			const body = init?.body as FormData;
			requests.push(body);
			// Mistral only diarizes with segment granularity (HTTP 422 for words).
			return Promise.resolve(
				Response.json(
					body.get("diarize") === "true" ? mistralDiarizedResponse : mistralWordResponse,
				),
			);
		}) as typeof fetch;
		const selection = await resolveDefaultModel(db, "speech-to-text");
		const result = await transcribeAudioRecording({
			audio: decodeAudioFile(audioFile),
			index: 0,
			resolvedModel: selection.model,
		});
		const output = await selection.model.transcribeAudio?.({
			data: Buffer.from("audio"),
			filename: "aufnahme-1.webm",
			mediaType: "audio/webm",
		});

		expect(
			requests
				.slice(0, 2)
				.map((body) => [body.get("diarize"), body.get("timestamp_granularities")]),
		).toEqual([
			["true", "segment"],
			[null, "word"],
		]);
		expect(requests.every((body) => !body.has("language"))).toBe(true);
		expect(formatTranscriptText(result)).toBe("Sprecher 1: Rauchen Sie?\nSprecher 2: Ich rauche.");
		expect(output?.words?.map(({ speaker, text }) => [speaker, text])).toEqual([
			["speaker_1", "Rauchen"],
			["speaker_1", "Sie?"],
			["speaker_2", "Ich"],
			["speaker_2", "rauche."],
		]);
	});

	test("direct Mistral keeps diarized segments when word timing fails", async () => {
		const { db } = await setupSpeechModel(
			"stt-mistral-direct-partial",
			{ baseUrl: "https://api.mistral.ai/v1", protocol: "openai-compatible" },
			"voxtral-mini-latest",
		);
		globalThis.fetch = ((_input, init) =>
			Promise.resolve(
				(init?.body as FormData | undefined)?.get("diarize") === "true"
					? Response.json(mistralDiarizedResponse)
					: new Response("unavailable", { status: 503 }),
			)) as typeof fetch;
		const selection = await resolveDefaultModel(db, "speech-to-text");
		const output = await selection.model.transcribeAudio?.({
			data: Buffer.from("audio"),
			filename: "aufnahme-1.webm",
			mediaType: "audio/webm",
		});
		expect(output?.words).toBeUndefined();
		expect(output?.segments?.map(({ speaker }) => speaker)).toEqual(["speaker_1", "speaker_2"]);
	});

	test("generic OpenAI-compatible servers receive only file and model", async () => {
		const { db } = await setupSpeechModel(
			"stt-compatible-generic",
			{ baseUrl: "http://localhost:8000", protocol: "openai-compatible" },
			"voxtral-mini-latest",
		);
		const requests = captureFetch({ text: "Hallo" });
		const selection = await resolveDefaultModel(db, "speech-to-text");
		await selection.model.transcribeAudio?.({
			data: Buffer.from("audio"),
			filename: "aufnahme-1.webm",
			mediaType: "audio/webm",
		});
		const body = requests[0]?.body as FormData;
		expect([...body.keys()].toSorted()).toEqual(["file", "model"]);
		expect(requests).toHaveLength(1);
	});

	test("malformed timing entries are dropped without losing the transcript", () => {
		expect(
			extractTranscriptTiming({
				duration: 3,
				segments: [{ end: 1, start: 2, text: "rückwärts" }, "kaputt"],
				words: [
					{ end: 0.5, speaker: 2, start: 0, word: "Ja" },
					{ end: Number.NaN, start: 0.6, word: "nein" },
					{ end: 1, speaker: { id: 1 }, start: 0.7, word: "doch" },
				],
			}),
		).toEqual({
			durationSeconds: 3,
			words: [
				{ end: 0.5, speaker: "2", start: 0, text: "Ja" },
				{ end: 1, start: 0.7, text: "doch" },
			],
		});
		expect(extractTranscriptTiming("text only")).toEqual({});
	});
});

describe("dictation transcription endpoint", () => {
	test("returns timed speakers and logs them only without ZDR", async () => {
		for (const zdr of [false, true]) {
			const { context, db, user } = await setupSpeechModel(
				`stt-endpoint-${zdr}`,
				{ baseUrl: null, protocol: "openrouter" },
				"microsoft/mai-transcribe-2",
			);
			if (zdr) {
				await createTestSubscription(db, user.id);
			}
			const requests = captureFetch(openRouterDiarizedResponse);
			// MAI needs WAV; the client converts and uploads that file as multipart.
			const wav = new Blob([Buffer.from("wav-audio")], { type: "audio/wav" });
			const { result } = await call(transcribeAudioHandler, { audio: wav, index: 1 }, { context });
			expect(requests[0]?.body).toMatchObject({
				input_audio: { data: Buffer.from("wav-audio").toString("base64"), format: "wav" },
			});
			expect(result).toMatchObject({
				backend: "stt",
				language: "de",
				text: "Rauchen Sie? Ich rauche.",
			});
			expect(result.words?.[3]).toEqual({
				end: 2.2,
				speaker: "1",
				start: 1.7,
				text: "rauche.",
			});
			await Bun.sleep(50);
			const [event] = await db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_SCRIBE_STT_EVENT_NAME));
			expect(event?.metadata).toMatchObject({ promptName: "stt:direct", zdrEnabled: zdr });
			if (zdr) {
				expect(event?.metadata).not.toHaveProperty("transcriptionDetails");
				expect(event?.result).toBe("[zdr - content redacted]");
			} else {
				expect(event?.metadata).toHaveProperty("transcriptionDetails.words.3.speaker", "1");
			}
			await server?.close();
			server = undefined;
		}
	});

	test("Corti streams with zero retention and always deletes the interaction", async () => {
		const originalWebSocket = globalThis.WebSocket;
		try {
			for (const outcome of ["completed", "error"] as const) {
				const { context, db } = await setupSpeechModel(
					`stt-corti-${outcome}`,
					{
						apiKey: "secret",
						baseUrl: "https://api.eu.corti.app/v2",
						options: { clientId: "client" },
						protocol: "corti",
					},
					"corti-transcripts",
					// The prompted mode does not apply to a speech-to-text service.
					{ defaultSpeechToTextMode: "multimodal" },
				);
				const requests: { method: string; url: string }[] = [];
				globalThis.fetch = ((input, init) => {
					const url = String(input);
					const method = init?.method ?? "GET";
					requests.push({ method, url });
					if (method === "DELETE") {
						return Promise.resolve(new Response(null, { status: 204 }));
					}
					if (/auth\.eu\.corti\.app\/realms\/base\//u.test(url)) {
						return Promise.resolve(Response.json({ access_token: "token", expires_in: 300 }));
					}
					return Promise.resolve(
						Response.json({
							interactionId: "interaction-1",
							websocketUrl:
								"wss://api.eu.corti.app/audio-bridge/v2/interactions/interaction-1/streams?tenant-name=base",
						}),
					);
				}) as typeof fetch;
				const sockets: { sent: unknown[]; url: string }[] = [];
				// A minimal /streams server: replies to config, flush and end like Corti.
				globalThis.WebSocket = class {
					readonly sent: unknown[] = [];
					private readonly listeners = new Map<string, ((event: unknown) => void)[]>();
					readonly url: string;
					constructor(url: string) {
						this.url = url;
						sockets.push(this);
						queueMicrotask(() => this.emit("open", {}));
					}
					addEventListener(type: string, listener: (event: unknown) => void) {
						this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
					}
					close() {
						this.listeners.clear();
					}
					send(data: unknown) {
						this.sent.push(data);
						const type =
							typeof data === "string" ? (JSON.parse(data) as { type: string }).type : null;
						const replies: Record<string, unknown>[] = [];
						if (type === "config") {
							replies.push({ type: "CONFIG_ACCEPTED" });
						} else if (type === "flush" && outcome === "error") {
							replies.push({ error: { details: "Patientendaten" }, type: "error" });
						} else if (type === "flush") {
							// Segments of different speakers may arrive out of order.
							replies.push(
								{
									data: [
										{ speakerId: 1, time: { end: 1.6, start: 1.3 }, transcript: "Ich" },
										{ speakerId: 0, time: { end: 1.1, start: 0 }, transcript: "Rauchen Sie?" },
									],
									type: "transcript",
								},
								{
									data: [
										{ speakerId: 1, time: { end: 2.2, start: 1.7 }, transcript: "rauche" },
										// Word-level Corti returns punctuation as its own word.
										{ speakerId: 1, time: { end: 2.2, start: 2.2 }, transcript: "." },
									],
									type: "transcript",
								},
								{ type: "flushed" },
							);
						} else if (type === "end") {
							replies.push({ credits: 0.01, type: "usage" }, { type: "ENDED" });
						}
						for (const reply of replies) {
							queueMicrotask(() => this.emit("message", { data: JSON.stringify(reply) }));
						}
					}
					private emit(type: string, event: unknown) {
						for (const listener of this.listeners.get(type) ?? []) {
							listener(event);
						}
					}
				} as unknown as typeof WebSocket;

				const audio = new Blob([Buffer.from("webm-audio")], { type: "audio/webm" });
				const transcription = call(transcribeAudioHandler, { audio }, { context });
				if (outcome === "completed") {
					const { result } = await transcription;
					expect(result).toMatchObject({ backend: "stt", text: "Rauchen Sie? Ich rauche." });
					expect(result.words?.[2]).toEqual({ end: 2.2, speaker: "1", start: 1.7, text: "rauche" });
					// Corti bills in credits; they are kept for billing.
					await Bun.sleep(50);
					const [event] = await db.select().from(usageEvent);
					expect(event?.metadata).toMatchObject({ providerUsage: { creditsConsumed: 0.01 } });
				} else {
					// Provider error details may contain patient data and are not passed on.
					await expect(transcription).rejects.toThrow("Corti-Transkription fehlgeschlagen (error)");
				}
				const [socket] = sockets;
				expect(new URL(socket?.url ?? "").searchParams.get("token")).toBe("Bearer token");
				const [config, recording] = socket?.sent ?? [];
				expect(JSON.parse(String(config))).toMatchObject({
					configuration: {
						retentionPolicy: "none",
						transcription: { diarize: true, primaryLanguage: "de", wordLevel: { enabled: true } },
					},
				});
				expect(Buffer.from(recording as Uint8Array).toString()).toBe("webm-audio");
				expect(requests.at(-1)).toEqual({
					method: "DELETE",
					url: "https://api.eu.corti.app/v2/interactions/interaction-1",
				});
				await server?.close();
				server = undefined;
			}
		} finally {
			globalThis.WebSocket = originalWebSocket;
		}
	});

	test("a live Corti session gives the browser only a streams token and only its owner ends it", async () => {
		const { context, db, user } = await setupSpeechModel(
			"stt-corti-live",
			{
				apiKey: "secret",
				baseUrl: "https://api.eu.corti.app/v2",
				options: { clientId: "live-client" },
				protocol: "corti",
			},
			"corti-transcripts",
		);
		const requests: { body: string; method: string; url: string }[] = [];
		globalThis.fetch = ((input, init) => {
			const url = String(input);
			const method = init?.method ?? "GET";
			const body = String(init?.body ?? "");
			requests.push({ body, method, url });
			if (method === "DELETE") {
				return Promise.resolve(new Response(null, { status: 204 }));
			}
			if (/auth\.eu\.corti\.app\/realms\/base\//u.test(url)) {
				const scope = new URLSearchParams(body).get("scope");
				return Promise.resolve(Response.json({ access_token: `token(${scope})`, expires_in: 300 }));
			}
			return Promise.resolve(
				Response.json({
					interactionId: "7d3f2c1e-9a4b-4c5d-8e6f-0a1b2c3d4e5f",
					websocketUrl:
						"wss://api.eu.corti.app/audio-bridge/v2/interactions/7d3f2c1e-9a4b-4c5d-8e6f-0a1b2c3d4e5f/streams?tenant-name=base",
				}),
			);
		}) as typeof fetch;

		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionLive: "recording",
		});
		const session = await call(startLiveTranscriptionHandler, undefined, { context });
		if (session.protocol !== "corti") {
			throw new Error(`expected a Corti session, got ${session.protocol}`);
		}
		// The REST token creates the interaction; the browser gets one that only opens streams.
		expect(new URL(session.websocketUrl).searchParams.get("token")).toBe(
			"Bearer token(openid streams)",
		);

		// Another user cannot end it, even with its ID.
		const other = await createTestUser(db, { email: "other@example.com" });
		await call(
			endLiveTranscriptionHandler,
			{ id: session.id },
			{ context: createTestContext({ db, session: other.session }) },
		);
		expect(requests.filter(({ method }) => method === "DELETE")).toEqual([]);

		await call(endLiveTranscriptionHandler, { id: session.id }, { context });
		await call(endLiveTranscriptionHandler, { id: session.id }, { context });
		// Deleted once; the usage event records the streamed seconds, measured on the server.
		expect(requests.filter(({ method }) => method === "DELETE")).toEqual([
			{
				body: "",
				method: "DELETE",
				url: "https://api.eu.corti.app/v2/interactions/7d3f2c1e-9a4b-4c5d-8e6f-0a1b2c3d4e5f",
			},
		]);
		const [event] = await db.select().from(usageEvent).where(eq(usageEvent.id, session.id));
		expect(event).toMatchObject({
			metadata: { audioSeconds: 0, promptName: "stt:live" },
			model: "corti-transcripts",
			name: AI_SCRIBE_STT_EVENT_NAME,
			userId: user.id,
		});
		await server?.close();
		server = undefined;
	});

	test("Mistral realtime models stream PCM with a model-scoped token; file models do not", async () => {
		const { context } = await setupSpeechModel(
			"stt-mistral-live",
			{
				apiKey: "mistral-key",
				baseUrl: "https://api.mistral.ai/v1",
				protocol: "openai-compatible",
			},
			"voxtral-mini-transcribe-realtime-2602",
		);
		const requests: { auth: string | null; body: string; url: string }[] = [];
		globalThis.fetch = ((input, init) => {
			requests.push({
				auth: new Headers(init?.headers).get("Authorization"),
				body: String(init?.body ?? ""),
				url: String(input),
			});
			return Promise.resolve(
				Response.json(
					{ client_secret: { expires_at: "2026-12-06T10:15:00Z", value: "rt_browser" } },
					{ status: 201 },
				),
			);
		}) as typeof fetch;

		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionLive: "pcm16",
		});
		expect(await call(startLiveTranscriptionHandler, undefined, { context })).toEqual({
			id: expect.any(String),
			protocol: "mistral",
			token: "rt_browser",
			websocketUrl:
				"wss://api.mistral.ai/v1/audio/transcriptions/realtime?model=voxtral-mini-transcribe-realtime-2602",
		});
		// The API key mints the token on the server; the browser only gets the token.
		expect(requests).toEqual([
			{
				auth: "Bearer mistral-key",
				body: JSON.stringify({
					model: "voxtral-mini-transcribe-realtime-2602",
					purpose: "realtime",
				}),
				url: "https://api.mistral.ai/v1/client/sessions",
			},
		]);
		await server?.close();
		server = undefined;

		// A file model of the same provider transcribes on stop and opens no session.
		const batch = await setupSpeechModel(
			"stt-mistral-batch",
			{
				apiKey: "mistral-key",
				baseUrl: "https://api.mistral.ai/v1",
				protocol: "openai-compatible",
			},
			"voxtral-mini-latest",
		);
		expect(
			await call(documentInputPolicyHandler, undefined, { context: batch.context }),
		).toMatchObject({
			transcriptionConfigured: true,
			transcriptionLive: null,
		});
		await expect(
			call(startLiveTranscriptionHandler, undefined, { context: batch.context }),
		).rejects.toThrow();
	});

	test("Corti connections check the client and serve only the audio slot", async () => {
		server = await startTestServer("stt-corti-admin");
		await createTestAiDefaults(server.db);
		const { session } = await createTestUser(server.db, { email: ADMIN_EMAIL });
		const context = createTestContext({ db: server.db, session });
		const urls: string[] = [];
		const tokenBodies: unknown[] = [];
		globalThis.fetch = ((input, init) => {
			const url = String(input);
			urls.push(url);
			if (url.includes("/token")) {
				tokenBodies.push(init?.body);
			}
			return Promise.resolve(
				Response.json(
					url.includes("/token")
						? { access_token: "token", expires_in: 300 }
						: { interactions: [] },
				),
			);
		}) as typeof fetch;
		await expect(
			call(
				providersHandler.connections.create,
				{ apiKey: "secret", name: "Corti", protocol: "corti" },
				{ context },
			),
		).rejects.toThrow("Corti Speech-to-Text benötigt Client-ID");
		const created = await call(
			providersHandler.connections.create,
			{ apiKey: "secret", name: "Corti", options: { clientId: "admin" }, protocol: "corti" },
			{ context },
		);
		// The client ID is a provider option; only the secret is the encrypted key.
		expect(created.options).toEqual({ clientId: "admin" });
		expect(String(tokenBodies.at(-1))).toBe(
			"client_id=admin&client_secret=secret&grant_type=client_credentials&scope=openid",
		);
		expect(created.baseUrl).toBe("https://api.eu.corti.app/v2");
		expect(urls.at(-1)).toBe("https://api.eu.corti.app/v2/interactions?pageSize=1");
		const [model] = await server.db.query.aiModel.findMany({
			where: eq(aiModel.providerId, created.id),
		});
		expect(model?.modelId).toBe("corti-transcripts");
		await expect(
			call(providersHandler.defaults.set, { defaultType: "text", modelId: model?.id }, { context }),
		).rejects.toThrow("nur als Audio-Modell");
		await call(
			providersHandler.defaults.set,
			{ defaultType: "speech-to-text", modelId: model?.id },
			{ context },
		);
	});

	test("prompted chat transcription returns text without timing", async () => {
		const { context } = await setupSpeechModel(
			"stt-endpoint-prompted",
			{ baseUrl: null, protocol: "openrouter" },
			"google/gemini-test",
			{ defaultSpeechToTextMode: "multimodal" },
		);
		aiMockState.nextGenerateTextText = "Diktierter Text";
		try {
			const audio = new Blob([Buffer.from("audio")], { type: chatAudioFile.mimeType });
			const { result } = await call(transcribeAudioHandler, { audio }, { context });
			expect(result).toEqual({ backend: "llm", text: "Diktierter Text" });
		} finally {
			delete aiMockState.nextGenerateTextText;
		}
	});

	test("policy and endpoint require a configured speech-to-text model", async () => {
		server = await startTestServer("stt-endpoint-missing");
		await createTestAiDefaults(server.db);
		await server.db
			.update(aiDefaults)
			.set({ defaultSpeechToTextModelId: null })
			.where(eq(aiDefaults.id, "global"));
		const { session } = await createTestUser(server.db);
		const context = createTestContext({ db: server.db, session });
		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionAudioFormat: null,
			transcriptionConfigured: false,
		});
		await expect(
			call(transcribeAudioHandler, { audio: new Blob(["audio"]) }, { context }),
		).rejects.toThrow(USER_MESSAGES.audioNotSupported);
		await expect(
			call(transcribeAudioHandler, { audio: new Blob([]) }, { context }),
		).rejects.toThrow("keine Audiodaten");
	});

	test("long dictations upload the compact browser recording", async () => {
		const { context } = await setupSpeechModel(
			"stt-endpoint-long",
			{ baseUrl: "https://api.mistral.ai/v1", protocol: "openai-compatible" },
			"voxtral-mini-latest",
		);
		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionAudioFormat: "original",
		});
		const uploads: File[] = [];
		globalThis.fetch = ((_input, init) => {
			uploads.push((init?.body as FormData | undefined)?.get("file") as File);
			return Promise.resolve(Response.json(mistralDiarizedResponse));
		}) as typeof fetch;
		// 30 MB: far above the old 12 MB base64 limit, about an hour of browser Opus.
		const recording = new Blob([new Uint8Array(30 * 1024 * 1024)], {
			type: "audio/mp4;codecs=opus",
		});
		const { result } = await call(transcribeAudioHandler, { audio: recording }, { context });
		expect(result.text).toBe("Rauchen Sie? Ich rauche.");
		expect(uploads[0]?.size).toBe(recording.size);
		expect(uploads[0]?.type).toBe("audio/mp4");

		const oversized = new Blob([new Uint8Array(100 * 1024 * 1024 + 1)], { type: "audio/webm" });
		await expect(call(transcribeAudioHandler, { audio: oversized }, { context })).rejects.toThrow(
			"Die Aufnahme ist zu groß",
		);
	});

	test("the policy asks for WAV only where the endpoint rejects browser formats", async () => {
		for (const [modelId, mode, format] of [
			["microsoft/mai-transcribe-2", "direct", "wav"],
			["microsoft/mai-transcribe-2.5", "direct", "wav"],
			["mistralai/voxtral-mini-transcribe", "direct", "original"],
			["google/gemini-test", "multimodal", "wav"],
		] as const) {
			const { context } = await setupSpeechModel(
				`stt-policy-${format}-${mode}-${modelId.length}`,
				{ baseUrl: null, protocol: "openrouter" },
				modelId,
				{ defaultSpeechToTextMode: mode },
			);
			// File models transcribe each recording once it stops; none of these stream.
			expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
				transcriptionAudioFormat: format,
				transcriptionLive: null,
			});
			await server?.close();
			server = undefined;
		}
	});

	test("without a speech model an audio-capable standard model transcribes", async () => {
		const { context, db } = await setupSpeechModel(
			"stt-standard-fallback",
			{ baseUrl: null, protocol: "openrouter" },
			"mistralai/voxtral-mini-transcribe",
			{ defaultStandardSupportsAudio: true },
		);
		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionAudioFormat: "original",
			transcriptionConfigured: true,
		});
		await db
			.update(aiDefaults)
			.set({ defaultSpeechToTextModelId: null })
			.where(eq(aiDefaults.id, "global"));
		// The chat model only transcribes; WAV is what every chat audio adapter accepts.
		expect(await call(documentInputPolicyHandler, undefined, { context })).toMatchObject({
			transcriptionAudioFormat: "wav",
			transcriptionConfigured: true,
		});
	});
});

describe("generation with client transcripts", () => {
	const transcript = {
		kind: "transcript" as const,
		name: "Aufnahme 1",
		text: "Sprecher 1: Rauchen Sie?\nSprecher 2: Ich rauche.",
	};
	const messages = [
		{
			id: "1",
			parts: [{ text: JSON.stringify({ notes: "" }), type: "text" as const }],
			role: "user" as const,
		},
	];

	test("scribe generation uses the transcript text without any audio model", async () => {
		server = await startTestServer("stt-scribe-transcript");
		await createTestAiDefaults(server.db);
		const { session, user } = await createTestUser(server.db);
		const context = createTestContext({ db: server.db, session });
		const { id: templateId } = await createTestTemplate(server.db, user.id);
		const requests = captureFetch({ text: "must not be called" });

		await call(
			scribeStreamHandler,
			{ audioFiles: [transcript], messages, templateId },
			{ context },
		);

		expect(requests).toEqual([]);
		// The plugin's instructions join the system prompt; its text joins the user's context.
		const [system, ...rest] = (aiMockState.lastStreamTextOptions as { messages: ModelMessage[] })
			.messages;
		expect(system).toMatchObject({ role: "system" });
		expect(JSON.stringify(system)).toContain("Sprecher N:");
		expect(JSON.stringify(system)).not.toContain("Ich rauche.");
		expect(JSON.stringify(rest)).toContain("Sprecher 1: Rauchen Sie?\\nSprecher 2: Ich rauche.");
	});

	test("input filling and the agent accept transcripts as text", async () => {
		server = await startTestServer("stt-fill-agent-transcript");
		await createTestAiDefaults(server.db);
		const { session, user } = await createTestUser(server.db);
		const context = createTestContext({ db: server.db, session });
		aiMockState.nextGenerateTextOutput = { suggestions: [{ field: "Raucher", value: "ja" }] };
		try {
			await call(
				fillInputsHandler,
				{ audioFiles: [transcript], inputFields: [{ label: "Raucher" }] },
				{ context },
			);
			expect(getPromptText(aiMockState.lastGenerateTextOptions)).toContain(
				"Sprecher 2: Ich rauche.",
			);
		} finally {
			delete aiMockState.nextGenerateTextOutput;
		}

		const media = await prepareAgentMedia({
			audioFiles: [transcript],
			contextFiles: [],
			db: server.db,
			strategy: await resolveAgentGenerationStrategy(server.db, {}),
			userId: user.id,
			zdr: false,
		});
		expect(media.injectedTextBlocks.join("\n")).toContain("Sprecher 2: Ich rauche.");
		expect(media.systemParts.join("\n")).toContain("Sprecher N:");
		expect(media.nativeContentParts).toEqual([]);
	});

	test("rejects recordings and empty or oversized transcripts", async () => {
		server = await startTestServer("stt-transcript-validation");
		await createTestAiDefaults(server.db);
		const { session, user } = await createTestUser(server.db);
		const context = createTestContext({ db: server.db, session });
		const { id: templateId } = await createTestTemplate(server.db, user.id);
		for (const [text, message] of [
			["   ", "ist leer"],
			["x".repeat(150_001), "ist zu lang"],
		] as const) {
			await expect(
				call(
					scribeStreamHandler,
					{ audioFiles: [{ ...transcript, text }], messages, templateId },
					{ context },
				),
			).rejects.toThrow(message);
		}
		// No audio reaches drafting, even from an older client that still sends recordings.
		const recording = { data: Buffer.from("audio").toString("base64"), mimeType: "audio/webm" };
		delete aiMockState.lastStreamTextOptions;
		await expect(
			call(
				scribeStreamHandler,
				{ audioFiles: [recording as never], messages, templateId },
				{ context },
			),
		).rejects.toThrow("wurde nicht transkribiert");
		expect(aiMockState.lastStreamTextOptions).toBeUndefined();
	});
});
