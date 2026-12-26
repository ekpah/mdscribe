import {
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	setSystemTime,
	spyOn,
	test,
} from "bun:test";

import { call } from "@orpc/server";
import { aiDefaults, aiModel, aiProvider, eq, usageEvent } from "@repo/database";
import * as ai from "ai";
import { z } from "zod";

import { aiMockState } from "@/__tests__/preload";
import type { TestServer } from "@/__tests__/setup";
import {
	createMockSession,
	createTestAiDefaults,
	createTestTemplate,
	createTestDecisionModel,
	createTestContext,
	createTestSubscription,
	createTestUser,
	startTestServer,
} from "@/__tests__/setup";
import { addScribeCitations } from "@/features/response-citations/markup";
import type { ScribeCitation } from "@/features/response-citations/markup";
import { encrypt } from "@/lib/encryption";
import { FILL_INPUT_PAYLOAD_LIMITS } from "@/lib/input-fill-limits";
import {
	AI_INPUT_FILL_EVENT_NAME,
	AI_SCRIBE_OCR_EVENT_NAME,
	AI_SCRIBE_STT_EVENT_NAME,
} from "@/lib/usage-event-names";
import { USER_MESSAGES } from "@/lib/user-messages";
import { scribeAgentChatHandler } from "@/orpc/scribe-agent";
import { scribeAgentGenerateSectionHandler } from "@/orpc/scribe-agent/generate-section";
import { composeFillInputsContext } from "@/orpc/scribe/context";
import { composeUserContext } from "@/orpc/scribe/context/user";
import { scribeStreamHandler } from "@/orpc/scribe/handlers";
import { fillInputsHandler, fillInputsStreamHandler } from "@/orpc/scribe/handlers/fill-inputs";
import type { FillInputsEvent } from "@/orpc/scribe/handlers/fill-inputs";
import { DEFAULT_SCRIBE_MODEL_CONFIG } from "@/orpc/scribe/handlers/scribe-stream";
import { composeFillInputsPrompt } from "@/orpc/scribe/prompts/core/fill-inputs";
import {
	buildCallOptions,
	resolveAgentGenerationStrategy,
	resolveDefaultModel,
	resolveGenerationStrategy,
	resolveTranscriptionSelection,
} from "@/orpc/scribe/providers";
import type { ResolvedModel } from "@/orpc/scribe/providers";
import { personalContextHandler } from "@/orpc/user/personal-context";
import { decodeAudioFile, transcribeAudioRecording } from "@/plugins/audio/server/transcribe";

/** Lower-case words of five or more letters, for matching mocked decision evidence. */
const longWords = (text: string) => new Set(text.toLowerCase().match(/[a-zäöüß]{5,}/gu));

/**
 * Comprehensive tests for scribe oRPC handlers
 *
 * Includes:
 * - Integration tests for streaming handlers (with mocked AI SDK)
 * - Usage limit and subscription tests
 */

describe("Scribe model config", () => {
	test("uses one default model config for all scribe generations", () => {
		// Temperature is intentionally omitted here: it resolves per model slot from
		// the admin-configured AiDefaults.default*Temperature at generation time.
		expect(DEFAULT_SCRIBE_MODEL_CONFIG).toEqual({
			maxTokens: 8000,
		});
	});
});

describe("Context Builder", () => {
	test("builds the autofill context with fill hints before the case and omits empty tags", () => {
		const contextXml = composeFillInputsContext({
			template: {
				content: "",
				examples: ["Beispiel A", "Beispiel B"],
				information: "Kurze Werte.",
				title: "Ausfüllhinweise",
			},
			textContext: {
				background: "I10 Hypertonie",
				notes: "Akute Dyspnoe",
			},
		});

		expect(contextXml).toStartWith("<context>\n<template_context>");
		expect(contextXml).toContain("<markdoc_tag_guidance>");
		// An empty template body gets no <content> block; the hints follow the title.
		expect(contextXml).toContain(
			"<title>\nAusfüllhinweise\n</title>\n<information>\nKurze Werte.\n</information>",
		);
		expect(contextXml).toContain("<example>\nBeispiel A\n</example>");
		expect(contextXml).toContain("<example>\nBeispiel B\n</example>");
		expect(contextXml.indexOf("<template_context>")).toBeLessThan(
			contextXml.indexOf("<patient_context>"),
		);
		expect(contextXml).toContain("<notizen>");
		expect(contextXml).toContain("<hintergrund>");
	});

	test("includes user_context when name is provided", () => {
		const session = createMockSession({
			email: "doctor@test.com",
			id: crypto.randomUUID(),
			name: "Dr. Test",
		});
		const userContext = composeUserContext(session.user);

		expect(userContext).toContain("<user_context>");
		expect(userContext).toContain(
			"<purpose>Informationen über den Arzt/Nutzer, der den Prompt ausfüllt</purpose>",
		);
		expect(userContext).toContain("Diese Daten gehören NICHT zum Patientenfall");
		expect(userContext).toContain("<name>Dr. Test</name>");
	});
});

describe("Model Selection Logic", () => {
	test("resolveGenerationStrategy sends media natively when standard model capabilities are declared", async () => {
		const server = await startTestServer("resolve-model-standard-capabilities");
		try {
			const providerId = crypto.randomUUID();
			const standardModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values([
				{
					displayName: "Standard Model",
					id: standardModelRecordId,
					modelId: "openrouter/test-standard",
					providerId,
					supportedParameters: ["reasoning"],
					supportsReasoning: true,
				},
			]);
			await server.db
				.insert(aiDefaults)
				.values({
					defaultStandardSupportsAudio: true,
					defaultStandardSupportsDocuments: true,
					defaultTextModelId: standardModelRecordId,
					defaultTextReasoningEffort: "high",
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultStandardSupportsAudio: true,
						defaultStandardSupportsDocuments: true,
						defaultTextModelId: standardModelRecordId,
						defaultTextReasoningEffort: "high",
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const strategy = await resolveGenerationStrategy(server.db, { hasFiles: true });
			expect(strategy.files).toEqual({ mode: "native" });
			expect(strategy.generation.model.modelName).toBe("openrouter/test-standard");
			expect(strategy.generation.reasoningEffort).toBe("high");
		} finally {
			await server.close();
		}
	});

	test("resolveAgentGenerationStrategy uses dedicated agent slot when standard agent capability is off", async () => {
		const server = await startTestServer("resolve-agent-model-slot");
		try {
			const providerId = crypto.randomUUID();
			const textModelRecordId = crypto.randomUUID();
			const agentModelRecordId = crypto.randomUUID();
			const audioModelRecordId = crypto.randomUUID();
			const fileModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values([
				{
					displayName: "Text Model",
					id: textModelRecordId,
					modelId: "openrouter/test-text",
					providerId,
					supportsReasoning: false,
				},
				{
					displayName: "Agent Model",
					id: agentModelRecordId,
					modelId: "openrouter/test-agent",
					providerId,
					supportedParameters: ["reasoning"],
					supportsReasoning: true,
				},
				{
					displayName: "Audio Model",
					id: audioModelRecordId,
					modelId: "openrouter/test-audio",
					providerId,
					supportsReasoning: false,
				},
				{
					displayName: "File Model",
					id: fileModelRecordId,
					modelId: "openrouter/test-file",
					providerId,
					supportsReasoning: false,
				},
			]);
			await server.db
				.insert(aiDefaults)
				.values({
					defaultAgentModelId: agentModelRecordId,
					defaultAgentReasoningEffort: "high",
					defaultAgentSupportsAudio: true,
					defaultAgentSupportsDocuments: false,
					defaultFileImageModelId: fileModelRecordId,
					defaultSpeechToTextModelId: audioModelRecordId,
					defaultStandardSupportsAgent: false,
					defaultTextModelId: textModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultAgentModelId: agentModelRecordId,
						defaultAgentReasoningEffort: "high",
						defaultAgentSupportsAudio: true,
						defaultAgentSupportsDocuments: false,
						defaultFileImageModelId: fileModelRecordId,
						defaultSpeechToTextModelId: audioModelRecordId,
						defaultStandardSupportsAgent: false,
						defaultTextModelId: textModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const strategy = await resolveAgentGenerationStrategy(server.db, { hasFiles: true });
			expect(strategy.usesStandardModel).toBe(false);
			expect(strategy.generation.slot).toBe("agent");
			expect(strategy.generation.model.modelName).toBe("openrouter/test-agent");
			expect(strategy.generation.reasoningEffort).toBe("high");
			expect(strategy.files).toMatchObject({
				mode: "preprocess",
				selection: { slot: "file-image" },
				strategy: "multimodal",
			});
		} finally {
			await server.close();
		}
	});

	test("resolveGenerationStrategy uses standard model without media plans for text-only input", async () => {
		const server = await startTestServer("resolve-model-text-only-default");
		try {
			const providerId = crypto.randomUUID();
			const textModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values([
				{
					displayName: "Text Model",
					id: textModelRecordId,
					modelId: "openrouter/test-text",
					providerId,
					supportsReasoning: false,
				},
			]);
			await server.db
				.insert(aiDefaults)
				.values({
					defaultTextModelId: textModelRecordId,
					defaultTextReasoningEffort: "low",
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultTextModelId: textModelRecordId,
						defaultTextReasoningEffort: "low",
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const strategy = await resolveGenerationStrategy(server.db, { hasFiles: false });
			expect(strategy.generation.model.modelName).toBe("openrouter/test-text");
			expect(strategy.generation.reasoningEffort).toBe("low");
			expect(strategy.files).toBeUndefined();
		} finally {
			await server.close();
		}
	});

	test("the audio plugin transcribes with the speech slot, else an audio-capable standard model", async () => {
		const server = await startTestServer("resolve-model-audio-default");
		try {
			const providerId = crypto.randomUUID();
			const textModelRecordId = crypto.randomUUID();
			const speechModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values([
				{
					displayName: "Text Model",
					id: textModelRecordId,
					modelId: "openrouter/test-text",
					providerId,
					supportsReasoning: false,
				},
				{
					displayName: "Speech Model",
					id: speechModelRecordId,
					modelId: "openrouter/test-speech",
					providerId,
					supportsReasoning: false,
				},
			]);
			await server.db
				.insert(aiDefaults)
				.values({
					defaultFileImageModelId: textModelRecordId,
					defaultSpeechToTextModelId: speechModelRecordId,
					defaultStandardSupportsAudio: false,
					defaultTextModelId: textModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultFileImageModelId: textModelRecordId,
						defaultSpeechToTextModelId: speechModelRecordId,
						defaultStandardSupportsAudio: false,
						defaultTextModelId: textModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const direct = await resolveTranscriptionSelection(server.db);
			expect(direct?.selection.model.modelName).toBe("openrouter/test-speech");
			expect(direct?.strategy).toBe("direct");

			await server.db
				.update(aiDefaults)
				.set({ defaultSpeechToTextMode: "multimodal" })
				.where(eq(aiDefaults.id, "global"));
			const prompted = await resolveTranscriptionSelection(server.db);
			expect(prompted?.strategy).toBe("multimodal");

			// Without the slot only an audio-capable standard model may transcribe; it returns text.
			await server.db
				.update(aiDefaults)
				.set({ defaultSpeechToTextModelId: null })
				.where(eq(aiDefaults.id, "global"));
			expect(await resolveTranscriptionSelection(server.db)).toBeNull();
			await server.db
				.update(aiDefaults)
				.set({ defaultStandardSupportsAudio: true })
				.where(eq(aiDefaults.id, "global"));
			const fallback = await resolveTranscriptionSelection(server.db);
			expect(fallback?.selection.model.modelName).toBe("openrouter/test-text");
			expect(fallback?.strategy).toBe("multimodal");
		} finally {
			await server.close();
		}
	});

	test("OpenRouter speech preprocessing uses the JSON transcription payload", async () => {
		const server = await startTestServer("openrouter-transcription-payload");
		const originalFetch = globalThis.fetch;
		try {
			const providerId = crypto.randomUUID();
			const speechModelRecordId = crypto.randomUUID();
			let requestBody: unknown;
			let requestContentType = "";
			let requestUrl = "";

			globalThis.fetch = ((input, init) => {
				requestUrl = String(input);
				requestContentType = new Headers(init?.headers).get("Content-Type") ?? "";
				requestBody = typeof init?.body === "string" ? JSON.parse(init.body) : null;
				return Promise.resolve(Response.json({ text: "Hallo Welt" }));
			}) as typeof fetch;

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "OpenRouter",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values({
				displayName: "Whisper Large v3",
				id: speechModelRecordId,
				modelId: "openai/whisper-large-v3",
				providerId,
				supportsReasoning: false,
			});
			await server.db
				.insert(aiDefaults)
				.values({
					defaultSpeechToTextModelId: speechModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultSpeechToTextModelId: speechModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const { user } = await createTestUser(server.db);
			const selection = await resolveDefaultModel(server.db, "speech-to-text");
			const result = await transcribeAudioRecording({
				audio: { data: Buffer.from("audio"), mimeType: "audio/webm;codecs=opus" },
				db: server.db,
				index: 0,
				resolvedModel: selection.model,
				userId: user.id,
				zdr: false,
			});

			expect(result.text).toBe("Hallo Welt");
			expect(requestUrl).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
			expect(requestContentType).toBe("application/json");
			expect(requestBody).toEqual({
				input_audio: {
					data: Buffer.from("audio").toString("base64"),
					format: "webm",
				},
				language: "de",
				model: "openai/whisper-large-v3",
				response_format: "verbose_json",
				timestamp_granularities: ["segment", "word"],
			});
			const [event] = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_SCRIBE_STT_EVENT_NAME));
			expect(event?.userId).toBe(user.id);
			expect(event?.metadata).toMatchObject({
				promptName: "stt:direct",
			});
		} finally {
			globalThis.fetch = originalFetch;
			await server.close();
		}
	});

	test("OpenAI-compatible speech preprocessing posts multipart form data", async () => {
		const server = await startTestServer("openai-compatible-transcription-payload");
		const originalFetch = globalThis.fetch;
		try {
			const providerId = crypto.randomUUID();
			const speechModelRecordId = crypto.randomUUID();
			let requestAuthorization = "";
			let requestBody: FormData | null = null;
			let requestUrl = "";

			globalThis.fetch = ((input, init) => {
				requestUrl = String(input);
				requestAuthorization = new Headers(init?.headers).get("Authorization") ?? "";
				requestBody = init?.body instanceof FormData ? init.body : null;
				return Promise.resolve(Response.json({ text: " Hallo Welt " }));
			}) as typeof fetch;

			await server.db.insert(aiProvider).values({
				apiKey: await encrypt("test-api-key"),
				baseUrl: "http://localhost:8000",
				id: providerId,
				name: "Local vLLM",
				protocol: "openai-compatible",
			});
			await server.db.insert(aiModel).values({
				displayName: "Whisper Large v3",
				id: speechModelRecordId,
				modelId: "whisper-large-v3",
				providerId,
				supportsReasoning: false,
			});
			await server.db
				.insert(aiDefaults)
				.values({
					defaultSpeechToTextModelId: speechModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultSpeechToTextModelId: speechModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const selection = await resolveDefaultModel(server.db, "speech-to-text");
			expect(selection.model.transcribeAudio).toBeDefined();

			const result = await transcribeAudioRecording({
				audio: { data: Buffer.from("audio"), mimeType: "audio/webm;codecs=opus" },
				index: 0,
				resolvedModel: selection.model,
			});

			expect(result.text).toBe("Hallo Welt");
			expect(requestUrl).toBe("http://localhost:8000/v1/audio/transcriptions");
			expect(requestAuthorization).toBe("Bearer test-api-key");
			const body = requestBody as FormData | null;
			expect(body).not.toBeNull();
			expect(body?.get("model")).toBe("whisper-large-v3");
			const file = body?.get("file");
			expect(file).toBeInstanceOf(File);
			expect((file as File).name).toBe("aufnahme-1.webm");
			expect((file as File).type).toBe("audio/webm");
		} finally {
			globalThis.fetch = originalFetch;
			await server.close();
		}
	});

	test("OpenAI-compatible transcription rejects empty transcription text", async () => {
		const server = await startTestServer("openai-compatible-transcription-empty");
		const originalFetch = globalThis.fetch;
		try {
			const providerId = crypto.randomUUID();
			const speechModelRecordId = crypto.randomUUID();

			globalThis.fetch = ((_input, _init) =>
				Promise.resolve(Response.json({ text: "   " }))) as typeof fetch;

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: "http://localhost:8000",
				id: providerId,
				name: "Local vLLM",
				protocol: "openai-compatible",
			});
			await server.db.insert(aiModel).values({
				displayName: "Whisper Large v3",
				id: speechModelRecordId,
				modelId: "whisper-large-v3",
				providerId,
				supportsReasoning: false,
			});
			await server.db
				.insert(aiDefaults)
				.values({
					defaultSpeechToTextModelId: speechModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultSpeechToTextModelId: speechModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const selection = await resolveDefaultModel(server.db, "speech-to-text");
			await expect(
				transcribeAudioRecording({
					audio: { data: Buffer.from("audio"), mimeType: "audio/webm" },
					index: 0,
					resolvedModel: selection.model,
				}),
			).rejects.toThrow("Transkription lieferte keinen Text.");
		} finally {
			globalThis.fetch = originalFetch;
			await server.close();
		}
	});

	test("resolveDefaultModel throws when required default is missing", async () => {
		const server = await startTestServer("resolve-model-missing-default");
		try {
			const providerId = crypto.randomUUID();
			const textModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values({
				displayName: "Text Model",
				id: textModelRecordId,
				modelId: "openrouter/test-text",
				providerId,
				supportsReasoning: false,
			});
			await server.db
				.insert(aiDefaults)
				.values({
					defaultFileImageModelId: textModelRecordId,
					defaultSpeechToTextModelId: null,
					defaultTextModelId: textModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultFileImageModelId: textModelRecordId,
						defaultSpeechToTextModelId: null,
						defaultTextModelId: textModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			await expect(resolveDefaultModel(server.db, "speech-to-text")).rejects.toThrow(
				USER_MESSAGES.modelUnavailable,
			);
		} finally {
			await server.close();
		}
	});
});

const createResolvedModel = (overrides: Partial<ResolvedModel>): ResolvedModel => ({
	isOpenRouter: false,
	model: "test/model",
	modelName: "test/model",
	openRouterRoutingMode: "default",
	providerId: "provider-1",
	providerProtocol: "tinfoil",
	supportedParameters: [],
	supportsReasoning: true,
	...overrides,
});

describe("audio plugin transcription input", () => {
	test("strips data URL envelopes from recordings", () => {
		const base64Audio = Buffer.from("audio").toString("base64");
		const audio = decodeAudioFile({
			data: `data:audio/mp4;base64,${base64Audio}`,
			mimeType: "audio/mp4",
		});
		expect(audio.data.toString()).toBe("audio");
	});

	test("rejects empty recordings before provider serialization", async () => {
		const transcribeAudio = mock(() => Promise.resolve({ text: "nie erreicht" }));
		await expect(
			transcribeAudioRecording({
				audio: decodeAudioFile({ data: "data:audio/mp4;base64,", mimeType: "audio/mp4" }),
				index: 0,
				resolvedModel: createResolvedModel({ transcribeAudio }),
			}),
		).rejects.toThrow("Audioaufnahme 1 enthält keine Audiodaten.");
		expect(transcribeAudio).not.toHaveBeenCalled();
	});
});

describe("buildCallOptions", () => {
	test("openrouter does not enforce ZDR for subscribed users", () => {
		const options = buildCallOptions({
			includeUsage: true,
			model: createResolvedModel({ isOpenRouter: true, providerProtocol: "openrouter" }),
			reasoningEffort: "high",
			userId: "user-1",
			zdr: true,
		});

		// The OpenRouter provider ignores top-level `reasoning`, so it stays in its options.
		expect(options).toEqual({
			providerOptions: {
				openrouter: {
					reasoning: { effort: "high" },
					usage: { include: true },
					user: "user-1",
				},
			},
		});
	});

	test.each([
		["nitro", "throughput"],
		["floor", "price"],
		["exacto", "exacto"],
	] as const)("sends %s routing mode as the %s provider sort", (openRouterRoutingMode, sort) => {
		const options = buildCallOptions({
			model: createResolvedModel({
				isOpenRouter: true,
				openRouterRoutingMode,
				providerProtocol: "openrouter",
			}),
		});

		expect(options).toEqual({
			providerOptions: { openrouter: { provider: { sort } } },
		});
	});

	test("tinfoil receives top-level reasoning and user via openaiCompatible options", () => {
		const options = buildCallOptions({
			model: createResolvedModel({ providerProtocol: "tinfoil" }),
			reasoningEffort: "medium",
			userId: "user-1",
		});

		expect(options).toEqual({
			providerOptions: { openaiCompatible: { user: "user-1" } },
			reasoning: "medium",
		});
	});

	test("openai-compatible receives only top-level reasoning", () => {
		const options = buildCallOptions({
			model: createResolvedModel({ providerProtocol: "openai-compatible" }),
			reasoningEffort: "low",
		});

		expect(options).toEqual({ reasoning: "low" });
	});

	test("openai receives top-level reasoning and user via openai options", () => {
		const options = buildCallOptions({
			model: createResolvedModel({ providerProtocol: "openai" }),
			reasoningEffort: "xhigh",
			userId: "user-1",
		});

		expect(options).toEqual({
			providerOptions: {
				openai: {
					// Not `undefined`: only null stops @ai-sdk/openai 4 from requesting summaries.
					reasoningSummary: null,
					user: "user-1",
				},
			},
			reasoning: "xhigh",
		});
	});

	test("anthropic keeps a fixed thinking budget alongside top-level reasoning", () => {
		const options = buildCallOptions({
			model: createResolvedModel({ providerProtocol: "anthropic" }),
			reasoningEffort: "medium",
		});

		expect(options).toEqual({
			providerOptions: {
				anthropic: { thinking: { budgetTokens: 8192, type: "enabled" } },
			},
			reasoning: "medium",
		});
	});

	test("sends reasoning when support is unknown", () => {
		const options = buildCallOptions({
			model: createResolvedModel({
				providerProtocol: "openai-compatible",
				supportedParameters: [],
				supportsReasoning: false,
			}),
			reasoningEffort: "high",
		});

		expect(options).toEqual({ reasoning: "high" });
	});

	test("omits reasoning when the model explicitly does not support it", () => {
		const options = buildCallOptions({
			model: createResolvedModel({
				providerProtocol: "openai-compatible",
				supportedParameters: ["temperature"],
				supportsReasoning: false,
			}),
			reasoningEffort: "high",
		});

		expect(options).toEqual({});
	});

	test("omits reasoning when effort is none", () => {
		const options = buildCallOptions({
			model: createResolvedModel({ providerProtocol: "anthropic" }),
			reasoningEffort: "none",
		});

		expect(options).toEqual({});
	});

	test("passes explicit off to OpenRouter when effort is none", () => {
		const options = buildCallOptions({
			model: createResolvedModel({
				isOpenRouter: true,
				providerProtocol: "openrouter",
			}),
			openRouterReasoningEffort: "none",
			reasoningEffort: "none",
		});

		expect(options).toEqual({
			providerOptions: { openrouter: { reasoning: { effort: "none" } } },
		});
	});

	test("keeps production-style OpenRouter none omitted without the playground flag", () => {
		const options = buildCallOptions({
			model: createResolvedModel({
				isOpenRouter: true,
				providerProtocol: "openrouter",
			}),
			reasoningEffort: "none",
		});

		expect(options).toEqual({ providerOptions: { openrouter: {} } });
	});

	test("gateway sends top-level reasoning for any model family, with an Anthropic budget", () => {
		const google = buildCallOptions({
			model: createResolvedModel({
				modelName: "google/gemini-3-pro",
				providerProtocol: "vercel-ai-gateway",
			}),
			reasoningEffort: "high",
			userId: "user-1",
		});
		const anthropic = buildCallOptions({
			model: createResolvedModel({
				modelName: "anthropic/claude-opus-4-1",
				providerProtocol: "vercel-ai-gateway",
			}),
			reasoningEffort: "low",
		});

		expect(google).toEqual({ providerOptions: { gateway: { user: "user-1" } }, reasoning: "high" });
		expect(anthropic).toEqual({
			providerOptions: {
				anthropic: { thinking: { budgetTokens: 4096, type: "enabled" } },
				gateway: {},
			},
			reasoning: "low",
		});
	});

	test("omits OpenRouter reasoning when no effort was provided", () => {
		const options = buildCallOptions({
			model: createResolvedModel({
				isOpenRouter: true,
				providerProtocol: "openrouter",
			}),
		});

		expect(options).toEqual({ providerOptions: { openrouter: {} } });
	});
});

describe("Fill Inputs Handler", () => {
	test("builds the autofill prompt around the shared context block", () => {
		const contextXml = composeFillInputsContext({
			template: {
				content: "",
				examples: ["Beispielwert: NYHA II"],
				information: "Bevorzuge kurze, eindeutige Werte.",
				title: "Ausfüllhinweise",
			},
			textContext: { notes: "I50.1 Akute Linksherzinsuffizienz" },
		});
		const inputFields = [
			{
				description: "NYHA-Klasse",
				label: "NYHA",
				options: ["I", "II", "III", "IV"],
				type: "switch" as const,
			},
		];
		const messages = composeFillInputsPrompt({ contextXml, inputFields });

		expect(messages[1].content).toContain("<patient_context>");
		expect(messages[1].content).toContain("<notizen>");
		expect(messages[1].content).toContain("I50.1 Akute Linksherzinsuffizienz");
		expect(messages[1].content).toContain("<information>");
		expect(messages[1].content).toContain("Bevorzuge kurze, eindeutige Werte.");
		expect(messages[1].content).toContain("<examples>");
		expect(messages[1].content).toContain("Beispielwert: NYHA II");
		expect(messages[1].content).toContain(
			`<input_fields>\n${JSON.stringify(inputFields)}\n</input_fields>`,
		);
		expect(messages[0].content).toContain("ansonsten berechnet die Anwendung aus den Komponenten");
		expect(messages[0].content).toContain("Explizite Ergebnisse haben Vorrang");
	});

	test("fills a list field and cites each entry on its own", async () => {
		const server = await startTestServer("fill-inputs-list");
		try {
			await createTestAiDefaults(server.db);
			const { session, user } = await createTestUser(server.db);
			await createTestSubscription(server.db, user.id);
			const context = createTestContext({ db: server.db, session });
			const entries = [
				{ grund: "Pneumonie", von: "2025-03-02" },
				{ grund: "Dekompensation", von: null },
			];
			aiMockState.nextGenerateTextOutput = {
				suggestions: [{ citations: [], field: "Aufenthalte", value: entries }],
			};
			aiMockState.nextCitationOutput = {
				annotations: [
					{ field: "Aufenthalte › Eintrag 2", passages: [2] },
					{ field: "Aufenthalte › Eintrag 1", passages: [1] },
				],
			};
			const result = await call(
				fillInputsHandler,
				{
					inputFields: [
						{
							columns: [
								{ label: "von", type: "date" as const },
								{ label: "grund", type: "string" as const },
							],
							label: "Aufenthalte",
							type: "list" as const,
						},
					],
					textContext: {
						notes:
							"03/2025 stationär wegen Pneumonie.\n\nSpäter Aufnahme bei kardialer Dekompensation.",
					},
				},
				{ context },
			);
			expect(result.suggestions.Aufenthalte?.value).toEqual(entries);
			expect(
				result.suggestions.Aufenthalte?.entryCitations?.map((citations) =>
					citations.map(({ quote }) => quote),
				),
			).toEqual([
				["03/2025 stationär wegen Pneumonie."],
				["Später Aufnahme bei kardialer Dekompensation."],
			]);
		} finally {
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextCitationOutput;
			await server.close();
		}
	});

	test("combines finite-choice values and literal citations with uncertain/text LLM fallback", async () => {
		const server = await startTestServer("fill-inputs-decisions");
		setSystemTime(new Date("2026-01-04T12:00:00Z"));
		const originalFetch = globalThis.fetch;
		let failure = false;
		let decisionCalls = 0;
		const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
					if (String(url) !== "https://openrouter.ai/api/alpha/decisions") {
						return originalFetch(url, init);
					}
					if (failure) {
						return Promise.resolve(
							Response.json({ error: "private provider error" }, { status: 503 }),
						);
					}
					decisionCalls += 1;
					const request = JSON.parse(String(init?.body)) as {
						model: string;
						provider: unknown;
						questions: Record<string, { instructions: string; criteria: Record<string, string> }>;
						state: string;
					};
					// The admin-selected decision model is used, not a hard-coded one.
					expect(request.model).toBe("typesafe/jev-1.14");
					const usage = { cost: 0.0002, input_tokens: 100, output_tokens: 20 };
					// Citation engine questions: every value is stated, and a passage
					// supports it when it names the field.
					if (Object.keys(request.questions).some((key) => key.startsWith("c_"))) {
						const state = JSON.parse(request.state) as {
							sources: { passages: { id: string; text: string }[] }[];
						};
						const passages = new Map(
							state.sources.flatMap((source) => source.passages).map(({ id, text }) => [id, text]),
						);
						const answers = Object.fromEntries(
							Object.entries(request.questions).map(([key, question]) => {
								if (key.startsWith("f_")) {
									const probabilities = { absent: 0.05, interpreted: 0.05, stated: 0.9 };
									return [key, { choice: "stated", confidence: 0.9, probabilities }];
								}
								const field = /Claim: «([^_:(]+)/u.exec(question.instructions)?.[1] ?? "";
								const passage = /source passage (\S+),/u.exec(question.instructions)?.[1] ?? "";
								return [key, { noul: passages.get(passage)?.includes(field) ? 0.95 : 0.05 }];
							}),
						);
						return Promise.resolve(Response.json({ answers, model: request.model, usage }));
					}
					expect(request.provider).toEqual({ data_collection: "deny" });
					// The decision model sees the same patient context as the LLM.
					expect(request.state).toContain("<patient_context>");
					expect(request.state).toContain("Geburtsdatum: 29.02.1980");
					const expected: Record<string, string> = {
						AnderesDatum: "",
						Aufnahme: "2025-12-21",
						Entlassung: "2026-01-01",
						Geburtsdatum: "1980-02-29",
						Kontrolle: "2026-01-18",
						PAWP: "-3.7",
						RA: "6",
						RV_Diastole: "2",
						Thrombose: "false",
						ZVD: "6",
						Zugang: "links",
					};
					// One question per field, three per date; options are values plus "other".
					const answers = Object.fromEntries(
						Object.entries(request.questions).map(([key, question]) => {
							const label = question.instructions.match(/"label":"([^"]+)"/)?.[1] ?? "";
							const part = key.slice(key.indexOf("_") + 1);
							const [year, month, day] = expected[label]?.split("-") ?? [];
							const wanted =
								{ day: String(Number(day)), month: String(Number(month)), year }[part] ??
								expected[label];
							const isNumber = question.instructions.includes('"type":"number"');
							const choice =
								Object.entries(question.criteria).find(([, description]) =>
									isNumber
										? Number(description.replace(",", ".")) === Number(wanted)
										: description.split(/\.? (?:\(|day)/u)[0] === wanted,
								)?.[0] ?? "other";
							// RV's selected probability is below the gate. An uncertain day is
							// accepted only if the date is written literally.
							const uncertainDay = part === "day" && ["Geburtsdatum", "Entlassung"].includes(label);
							let chance = uncertainDay ? 0.7 : 0.95;
							if (label === "RV_Diastole") {
								chance = 0.949;
							}
							return [
								key,
								{
									choice,
									confidence: 0.99,
									probabilities: Object.fromEntries([
										["other", Number((1 - chance).toFixed(3))],
										[choice, chance],
									]),
								},
							];
						}),
					);
					return Promise.resolve(Response.json({ answers, model: "typesafe/jev-1.14", usage }));
				},
				{ preconnect: originalFetch.preconnect },
			),
		);
		try {
			const { providerId } = await createTestAiDefaults(server.db);
			await server.db
				.update(aiProvider)
				.set({ apiKey: await encrypt("synthetic-key") })
				.where(eq(aiProvider.id, providerId));
			const { session, user } = await createTestUser(server.db);
			await createTestSubscription(server.db, user.id);
			const context = createTestContext({ db: server.db, session });
			// Without a configured decision model, autofill stays LLM-only.
			aiMockState.nextGenerateTextOutput = {
				suggestions: [
					{ citations: [{ quote: "* PAWP mmHg\n* -3,7", source: 1 }], field: "PAWP", value: -3.7 },
				],
			};
			await call(
				fillInputsHandler,
				{
					inputFields: [{ label: "PAWP", type: "number" as const }],
					textContext: { notes: "{% table %}\n---\n* PAWP mmHg\n* -3,7\n{% /table %}" },
				},
				{ context },
			);
			expect(decisionCalls).toBe(0);
			await createTestDecisionModel(server.db, providerId);
			const input = {
				inputFields: [
					{ label: "PAWP", type: "number" as const },
					{ label: "RV_Diastole", type: "number" as const },
					{ label: "Zugang", options: ["rechts", "links"], type: "switch" as const },
					{ label: "Beurteilung", type: "string" as const },
					{ label: "Thrombose", type: "boolean" as const },
					{ label: "Embolie", type: "boolean" as const },
					{ label: "Infusionsrate", type: "string" as const, unit: "ml/h" },
					{ label: "Aufnahme", type: "date" as const },
					{ label: "Kontrolle", type: "date" as const },
					{ label: "Entlassung", type: "date" as const },
					{ label: "Geburtsdatum", type: "date" as const },
					{ label: "AnderesDatum", type: "date" as const },
					{ label: "ZVD", type: "number" as const },
					{ label: "RA", type: "number" as const },
				],
				textContext: {
					notes:
						"{% table %}\n---\n* PAWP mmHg\n* -3,7\n---\n* RV mmHg\n* 49 / 2 (19)\n---\n* ZVD mmHg\n* 6\n---\n* RA mmHg\n* 6\n{% /table %}\n\nZugang: links\n\nBeurteilung: PH\n\nThrombose: ausgeschlossen\n\nInfusionsrate: 2,5 ml/h\n\nAufnahme: vor 14 Tagen\n\nKontrolle: in 14 Tagen\n\nEntlassung: vor 3 Tagen\n\nGeburtsdatum: 29.02.1980\n\nAnderes Datum: Ende Februar",
				},
			};
			const remaining = [
				{
					citations: [{ quote: "RV mmHg\n49 / 2 (19)", source: 1 }],
					field: "RV_Diastole",
					value: 2,
				},
				{ citations: [{ quote: "Beurteilung: PH", source: 1 }], field: "Beurteilung", value: "PH" },
				// Quantities written as text are LLM work.
				{
					citations: [{ quote: "Infusionsrate: 2,5 ml/h", source: 1 }],
					field: "Infusionsrate",
					value: "2,5",
				},
			];
			aiMockState.nextGenerateTextOutput = { suggestions: remaining };
			// With a decision model, the citation engine cites LLM values; no LLM citation pass.
			const result = await call(fillInputsHandler, input, { context });
			expect(result.suggestions).toEqual({
				Aufnahme: {
					citations: [{ quote: "Aufnahme: vor 14 Tagen", source: "mdscribe://input/notes" }],
					value: "2025-12-21",
				},
				Beurteilung: {
					citations: [{ quote: "Beurteilung: PH", source: "mdscribe://input/notes" }],
					value: "PH",
				},
				Geburtsdatum: {
					citations: [{ quote: "Geburtsdatum: 29.02.1980", source: "mdscribe://input/notes" }],
					value: "1980-02-29",
				},
				Infusionsrate: {
					citations: [{ quote: "Infusionsrate: 2,5 ml/h", source: "mdscribe://input/notes" }],
					value: "2,5",
				},
				Kontrolle: {
					citations: [{ quote: "Kontrolle: in 14 Tagen", source: "mdscribe://input/notes" }],
					value: "2026-01-18",
				},
				PAWP: {
					citations: [{ quote: "* PAWP mmHg\n* -3,7", source: "mdscribe://input/notes" }],
					value: -3.7,
				},
				// Both rows read 6; each value cites the row naming its field.
				RA: {
					citations: [{ quote: "* RA mmHg\n* 6", source: "mdscribe://input/notes" }],
					value: 6,
				},
				RV_Diastole: {
					citations: [{ quote: "* RV mmHg\n* 49 / 2 (19)", source: "mdscribe://input/notes" }],
					value: 2,
				},
				Thrombose: {
					citations: [{ quote: "Thrombose: ausgeschlossen", source: "mdscribe://input/notes" }],
					value: false,
				},
				ZVD: {
					citations: [{ quote: "* ZVD mmHg\n* 6", source: "mdscribe://input/notes" }],
					value: 6,
				},
				Zugang: {
					citations: [{ quote: "Zugang: links", source: "mdscribe://input/notes" }],
					value: "links",
				},
			});
			// The stream shows decision-model answers before the LLM has filled the rest.
			aiMockState.nextGenerateTextOutput = { suggestions: remaining };
			const events: FillInputsEvent[] = [];
			for await (const event of await call(fillInputsStreamHandler, input, { context })) {
				events.push(event);
			}
			expect(events.map(({ stage }) => stage)).toEqual(["decisions", "values", "complete"]);
			expect(events[0].suggestions.PAWP.value).toBe(-3.7);
			expect(events[0].suggestions).not.toHaveProperty("Beurteilung");
			expect(events[1].suggestions.Beurteilung).toEqual({ value: "PH" });
			expect(events[2].suggestions).toEqual(result.suggestions);
			// If all fields are decided, an invalid fallback output must never be needed.
			aiMockState.nextGenerateTextOutput = { invalid: true };
			const finiteOnly = await call(
				fillInputsHandler,
				{ ...input, inputFields: [input.inputFields[0], input.inputFields[2]] },
				{ context },
			);
			expect(finiteOnly.suggestions.PAWP.value).toBe(-3.7);
			expect(finiteOnly.suggestions.Zugang.value).toBe("links");
			const datesOnly = await call(
				fillInputsHandler,
				{ ...input, inputFields: [input.inputFields[7], input.inputFields[8]] },
				{ context },
			);
			expect(datesOnly.suggestions).toMatchObject({
				Aufnahme: { value: "2025-12-21" },
				Kontrolle: { value: "2026-01-18" },
			});
			// One decision call per request, plus one citation call when the LLM filled fields.
			expect(decisionCalls).toBe(6);
			aiMockState.nextGenerateTextOutput = { suggestions: [remaining[2]] };
			const quantityOnly = await call(
				fillInputsHandler,
				{ ...input, inputFields: [input.inputFields[6]] },
				{ context },
			);
			expect(decisionCalls).toBe(7);
			expect(quantityOnly.suggestions.Infusionsrate.value).toBe("2,5");
			failure = true;
			aiMockState.nextGenerateTextOutput = {
				suggestions: [
					...remaining,
					{ citations: [{ quote: "* PAWP mmHg\n* -3,7", source: 1 }], field: "PAWP", value: -3.7 },
					{
						citations: [{ quote: "Thrombose: ausgeschlossen", source: 1 }],
						field: "Thrombose",
						value: false,
					},
					{ citations: [{ quote: "Zugang: links", source: 1 }], field: "Zugang", value: "links" },
					...Object.entries(result.suggestions)
						.filter(([field]) =>
							["RA", "ZVD", "Aufnahme", "Kontrolle", "Geburtsdatum"].includes(field),
						)
						.map(([field, suggestion]) => ({
							citations: suggestion.citations?.map(({ quote }) => ({ quote, source: 1 })),
							field,
							value: suggestion.value,
						})),
				],
			};
			aiMockState.nextCitationOutput = {
				annotations: [
					{ field: "RV_Diastole", passages: [2] },
					{ field: "Beurteilung", passages: [6] },
					{ field: "Infusionsrate", passages: [8] },
					{ field: "PAWP", passages: [1] },
					{ field: "ZVD", passages: [3] },
					{ field: "RA", passages: [4] },
					{ field: "Zugang", passages: [5] },
					{ field: "Thrombose", passages: [7] },
					{ field: "Aufnahme", passages: [9] },
					{ field: "Kontrolle", passages: [10] },
					{ field: "Geburtsdatum", passages: [12] },
				],
			};
			const fallback = await call(fillInputsHandler, input, { context });
			expect(fallback.suggestions).toEqual(result.suggestions);
		} finally {
			setSystemTime();
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextCitationOutput;
			fetchSpy.mockRestore();
			await server.close();
		}
	});

	test("passes OCR text and field definitions to the separate text model", async () => {
		const server = await startTestServer("fill-inputs-ocr");
		try {
			const { providerId } = await createTestAiDefaults(server.db);
			const ocrModelId = crypto.randomUUID();
			await server.db
				.insert(aiModel)
				.values({ displayName: "OCR", id: ocrModelId, modelId: "test-ocr", providerId });
			await server.db
				.update(aiDefaults)
				.set({
					defaultFileImageModelId: ocrModelId,
					defaultStandardSupportsDocuments: false,
				})
				.where(eq(aiDefaults.id, "global"));
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const inputFields = [
				{
					description: "Alter des Patienten",
					label: "Alter",
					type: "number" as const,
					unit: "Jahre",
				},
			];
			const input = {
				contextFiles: [
					{
						data: Buffer.from("test-pdf").toString("base64"),
						mimeType: "application/pdf",
						name: "befund.pdf",
						size: 8,
					},
				],
				inputFields,
			};
			const expectedOcrResult = {
				text: "Patient ist 75 Jahre alt.",
			};
			aiMockState.nextOcrOutput = expectedOcrResult;
			aiMockState.nextGenerateTextOutput = {
				suggestions: [{ citations: [], field: "Alter", value: 75 }],
			};
			const result = await call(fillInputsHandler, input, { context });
			expect(result.suggestions).toEqual({ Alter: { value: 75 } });
			expect(result.ocrResults[0]).toMatchObject({
				backend: "llm",
				text: expectedOcrResult.text,
			});
			expect(result.ocrResults[0].pages).toBeUndefined();
			const ocrOptions = aiMockState.lastOcrGenerateTextOptions as {
				messages: { content: unknown }[];
				output: { schema: z.ZodType };
			};
			expect(ocrOptions.messages[0]?.content).toContain("Do not return citation blocks");
			const providerSchema = JSON.stringify(z.toJSONSchema(ocrOptions.output.schema));
			expect(providerSchema).not.toContain("exclusiveMinimum");
			expect(providerSchema).not.toContain("maxItems");
			expect(providerSchema).not.toContain("minLength");
			const options = aiMockState.lastGenerateTextOptions as { messages: { content: unknown }[] };
			expect(typeof options.messages[1].content).toBe("string");
			expect(options.messages[1].content).toContain('"text":"Patient ist 75 Jahre alt."');
			expect(options.messages[1].content).not.toContain('"ocrResult"');
			expect(options.messages[1].content).toContain(JSON.stringify(inputFields));
			expect(options.messages[1].content).not.toContain(input.contextFiles[0].data);
			const events = await server.db.select().from(usageEvent);
			expect(events).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						model: "test-ocr",
						name: AI_SCRIBE_OCR_EVENT_NAME,
						result: "Patient ist 75 Jahre alt.",
					}),
					expect.objectContaining({
						model: "openrouter/test-model",
						name: AI_INPUT_FILL_EVENT_NAME,
						result: '{"Alter":{"value":75}}',
					}),
				]),
			);
			const ocrEvent = events.find(
				(event) =>
					event.name === AI_SCRIBE_OCR_EVENT_NAME &&
					(event.metadata as Record<string, unknown>)?.promptName === "ocr:document",
			);
			expect(ocrEvent?.metadata).not.toHaveProperty("ocr.pages");
			const inferenceEvent = events.find(
				(event) =>
					event.name === AI_SCRIBE_OCR_EVENT_NAME &&
					(event.metadata as Record<string, unknown>)?.promptName === "ocr:llm-page",
			);
			expect(inferenceEvent).toMatchObject({
				cost: "0.002000",
				inputTokens: 50,
				outputTokens: 25,
				totalTokens: 75,
				userId: user.id,
			});

			aiMockState.nextOcrOutput = { text: "  \n" };
			await expect(call(fillInputsHandler, input, { context })).rejects.toThrow(
				"Die Dateianalyse hat keinen Text geliefert",
			);
			const fillEvents = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_INPUT_FILL_EVENT_NAME));
			expect(fillEvents).toHaveLength(1);
		} finally {
			delete aiMockState.nextGenerateTextText;
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextOcrOutput;
			delete aiMockState.lastOcrGenerateTextOptions;
			await server.close();
		}
	});

	test("allows text-only autofill through the default text model", async () => {
		const server = await startTestServer("fill-inputs-text-only");
		try {
			const providerId = crypto.randomUUID();
			const textModelRecordId = crypto.randomUUID();

			await server.db.insert(aiProvider).values({
				apiKey: null,
				baseUrl: null,
				id: providerId,
				name: "Test Provider",
				protocol: "openrouter",
			});
			await server.db.insert(aiModel).values([
				{
					displayName: "Text Model",
					id: textModelRecordId,
					modelId: "openrouter/test-text",
					providerId,
					supportsReasoning: false,
				},
			]);
			await server.db
				.insert(aiDefaults)
				.values({
					defaultFileImageModelId: textModelRecordId,
					defaultSpeechToTextModelId: null,
					defaultStandardSupportsAudio: true,
					defaultStandardSupportsDocuments: true,
					defaultTextModelId: textModelRecordId,
					id: "global",
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					set: {
						defaultFileImageModelId: textModelRecordId,
						defaultSpeechToTextModelId: null,
						defaultStandardSupportsAudio: true,
						defaultStandardSupportsDocuments: true,
						defaultTextModelId: textModelRecordId,
						updatedAt: new Date(),
					},
					target: aiDefaults.id,
				});

			const { user } = await createTestUser(server.db);
			const context = createTestContext({
				db: server.db,
				session: createMockSession(user),
			});
			aiMockState.nextGenerateTextOutput = {
				suggestions: [
					{
						citations: [
							{
								quote: "I50.1 Akute Linksherzinsuffizienz",
								source: 1,
							},
						],
						field: "Aufnahmediagnose",
						value: "I50.1 Akute Linksherzinsuffizienz",
					},
				],
			};
			aiMockState.nextCitationOutput = {
				annotations: [{ field: "Aufnahmediagnose", passages: [1] }],
			};
			const result = await call(
				fillInputsHandler,
				{
					inputFields: [
						{
							label: "Aufnahmediagnose",
							type: "string",
						},
					],
					templateExamples: ["Aufnahmediagnose: I50.1"],
					templateInformation: "Nur gesicherte Angaben übernehmen.",
					textContext: {
						background: "I50.1 Akute Linksherzinsuffizienz",
					},
				},
				{ context },
			);

			expect(result.suggestions).toEqual({
				Aufnahmediagnose: {
					citations: [
						{
							quote: "I50.1 Akute Linksherzinsuffizienz",
							source: "mdscribe://input/background",
						},
					],
					value: "I50.1 Akute Linksherzinsuffizienz",
				},
			});
			expect(aiMockState.lastGenerateTextOptions).toMatchObject({
				model: {
					wrappedLanguageModel: {
						middleware: { kind: "extract-json-middleware" },
					},
				},
			});
			const generatedMessages = (
				aiMockState.lastGenerateTextOptions as {
					messages?: { content?: string; role?: string }[];
				}
			).messages;
			expect(generatedMessages?.[1]?.content).toContain("<examples>");
			expect(generatedMessages?.[1]?.content).toContain("Aufnahmediagnose: I50.1");

			const [event] = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_INPUT_FILL_EVENT_NAME));
			expect(event?.userId).toBe(user.id);
			expect(event?.model).toBe("openrouter/test-text");
			expect(event?.inputData).toMatchObject({
				templateExampleCount: 1,
				templateExamplesCharacters: "Aufnahmediagnose: I50.1".length,
				templateInformationCharacters: "Nur gesicherte Angaben übernehmen.".length,
				textContext: {
					background: "I50.1 Akute Linksherzinsuffizienz",
				},
			});
		} finally {
			await server.close();
		}
	});

	test("streams inferred values before evidence and preserves them if citation enrichment fails", async () => {
		const server = await startTestServer("fill-inputs-citation-pass");
		try {
			await createTestAiDefaults(server.db);
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const input = {
				inputFields: [
					{ label: "tlc_abs", type: "number" as const },
					{ label: "beurteilung", type: "string" as const },
					{ label: "dlco", type: "number" as const },
				],
				textContext: {
					background: "TLC: 3,78 L (92 %), z-score: -0,55",
					notes: "FEV1/FVC: 81,26 %",
				},
			};
			const values = {
				beurteilung: { value: "Keine Obstruktion, keine Restriktion." },
				tlc_abs: { value: 3.78 },
			};
			const generated = {
				suggestions: Object.entries(values).map(([field, suggestion]) => ({
					field,
					...suggestion,
				})),
			};
			aiMockState.nextGenerateTextOutput = generated;
			aiMockState.nextCitationOutput = {
				annotations: [
					{ field: "tlc_abs", passages: [1], value: 999 },
					{ field: "beurteilung", passages: [2, 1, 2, 0, 3, 1.5], value: "rewritten" },
					{ field: "injected", passages: [1] },
				],
			};
			const events: FillInputsEvent[] = [];
			for await (const event of await call(fillInputsStreamHandler, input, { context })) {
				events.push(event);
			}
			expect(events.map(({ stage }) => stage)).toEqual(["values", "complete"]);
			expect(events[0].suggestions).toEqual(values);
			expect(events[1].suggestions).toEqual({
				beurteilung: {
					...values.beurteilung,
					citations: [
						{ quote: input.textContext.notes, source: "mdscribe://input/notes" },
						{ quote: input.textContext.background, source: "mdscribe://input/background" },
					],
				},
				tlc_abs: {
					citations: [
						{ quote: input.textContext.background, source: "mdscribe://input/background" },
					],
					value: 3.78,
				},
			});
			aiMockState.nextGenerateTextOutput = generated;
			aiMockState.citationError = new Error("Citation provider unavailable");
			const fallback = await call(fillInputsHandler, input, { context });
			expect(fallback).toEqual({ citationError: true, ocrResults: [], suggestions: values });
		} finally {
			delete aiMockState.citationError;
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextCitationOutput;
			await server.close();
		}
	});

	test("adds native-file citations only after the vision model has supplied values", async () => {
		const server = await startTestServer("fill-inputs-native-citations");
		try {
			await createTestAiDefaults(server.db);
			await server.db
				.update(aiDefaults)
				.set({ defaultFileImageModelId: null, defaultStandardSupportsDocuments: true })
				.where(eq(aiDefaults.id, "global"));
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			aiMockState.nextGenerateTextOutput = {
				suggestions: [{ field: "Befund", value: "Unauffällig" }],
			};
			aiMockState.nextOcrOutput = { text: "Befund: Unauffällig" };
			aiMockState.nextCitationOutput = { annotations: [{ field: "Befund", passages: [1] }] };
			const events: FillInputsEvent[] = [];
			const input = {
				contextFiles: [
					{
						data: "iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQAAAACCEkxzAAAAEklEQVQoz2P4DwUMo4xRBukMAOPT/hB1CzVqAAAAAElFTkSuQmCC",
						id: "native-file",
						mimeType: "image/png",
						name: "befund.png",
						size: 75,
					},
				],
				inputFields: [{ label: "Befund", type: "string" as const }],
			};
			for await (const event of await call(fillInputsStreamHandler, input, { context })) {
				events.push(event);
			}
			expect(events[0]).toEqual({
				ocrResults: [],
				stage: "values",
				suggestions: { Befund: { value: "Unauffällig" } },
			});
			expect(events[1]).toMatchObject({
				ocrResults: [{ text: "Befund: Unauffällig" }],
				stage: "complete",
				suggestions: {
					Befund: {
						citations: [{ quote: "Befund: Unauffällig", source: "mdscribe://file/native-file" }],
						value: "Unauffällig",
					},
				},
			});
			// Native bytes still reach generation, but the next evidence pass reuses submitted OCR.
			const beforeRepeat = aiMockState.generateTextCallCount;
			aiMockState.nextGenerateTextOutput = {
				suggestions: [{ field: "Befund", value: "Unauffällig" }],
			};
			aiMockState.nextOcrOutput = { text: "This must not replace the cached transcription" };
			aiMockState.nextCitationOutput = { annotations: [{ field: "Befund", passages: [1] }] };
			const repeated = await call(
				fillInputsHandler,
				{
					...input,
					contextFiles: [{ ...input.contextFiles[0], ocrResult: events[1].ocrResults[0] }],
				},
				{ context },
			);
			expect(repeated).toEqual({
				ocrResults: events[1].ocrResults,
				suggestions: events[1].suggestions,
			});
			// Generation + annotation, no additional OCR request.
			expect(aiMockState.generateTextCallCount - beforeRepeat).toBe(2);
			const beforeEmpty = aiMockState.generateTextCallCount;
			aiMockState.nextGenerateTextOutput = { suggestions: [] };
			const empty = await call(fillInputsHandler, input, { context });
			expect(empty).toEqual({ ocrResults: [], suggestions: {} });
			expect(aiMockState.generateTextCallCount - beforeEmpty).toBe(1);
		} finally {
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextOcrOutput;
			delete aiMockState.nextCitationOutput;
			await server.close();
		}
	});

	test("keeps completed native OCR when a later file fails and reuses it on retry", async () => {
		const server = await startTestServer("fill-native-partial-ocr");
		const originalGenerate = ai.generateText;
		let ocrCalls = 0;
		const modelSpy = spyOn(ai, "generateText").mockImplementation((options) => {
			if (JSON.stringify(options.messages).includes("You are an OCR engine")) {
				ocrCalls += 1;
				if (ocrCalls === 2) {
					throw new Error("Second document unavailable");
				}
			}
			return originalGenerate(options);
		});
		try {
			await createTestAiDefaults(server.db);
			await server.db
				.update(aiDefaults)
				.set({ defaultFileImageModelId: null, defaultStandardSupportsDocuments: true })
				.where(eq(aiDefaults.id, "global"));
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const input = {
				contextFiles: ["first", "second"].map((id) => ({
					data: "iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQAAAACCEkxzAAAAEklEQVQoz2P4DwUMo4xRBukMAOPT/hB1CzVqAAAAAElFTkSuQmCC",
					id,
					mimeType: "image/png",
					name: `${id}.png`,
					size: 75,
				})),
				inputFields: [{ label: "Befund", type: "string" as const }],
			};
			const generated = { suggestions: [{ field: "Befund", value: "Unauffällig" }] };
			aiMockState.nextGenerateTextOutput = generated;
			aiMockState.nextOcrOutput = { text: "Erster Befund: Unauffällig" };
			const partial = await call(fillInputsHandler, input, { context });
			expect(partial).toEqual({
				citationError: true,
				ocrResults: [{ backend: "llm", text: "Erster Befund: Unauffällig" }],
				suggestions: { Befund: { value: "Unauffällig" } },
			});
			expect(ocrCalls).toBe(2);
			aiMockState.nextGenerateTextOutput = generated;
			aiMockState.nextOcrOutput = { text: "Zweiter Befund: Unauffällig" };
			aiMockState.nextCitationOutput = { annotations: [{ field: "Befund", passages: [2] }] };
			const repeated = await call(
				fillInputsHandler,
				{
					...input,
					contextFiles: input.contextFiles.map((file, index) => ({
						...file,
						...(partial.ocrResults[index] ? { ocrResult: partial.ocrResults[index] } : {}),
					})),
				},
				{ context },
			);
			expect(ocrCalls).toBe(3);
			expect(repeated.ocrResults.map(({ text }) => text)).toEqual([
				"Erster Befund: Unauffällig",
				"Zweiter Befund: Unauffällig",
			]);
			expect(repeated.suggestions.Befund).toEqual({
				citations: [{ quote: "Zweiter Befund: Unauffällig", source: "mdscribe://file/second" }],
				value: "Unauffällig",
			});
		} finally {
			modelSpy.mockRestore();
			delete aiMockState.nextGenerateTextOutput;
			delete aiMockState.nextOcrOutput;
			delete aiMockState.nextCitationOutput;
			await server.close();
		}
	});

	test.each(["caller", "budget"] as const)(
		"stops native evidence extraction on %s abort and keeps streamed values",
		async (abortSource) => {
			const server = await startTestServer("fill-native-abort");
			const caller = new AbortController();
			const budget = new AbortController();
			const started = Promise.withResolvers<AbortSignal>();
			const originalGenerate = ai.generateText;
			const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
			let ocrCalls = 0;
			const timeoutSpy = spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
				ms === 30_000 ? budget.signal : originalTimeout(ms),
			);
			const modelSpy = spyOn(ai, "generateText").mockImplementation((options) => {
				if (JSON.stringify(options.messages).includes("You are an OCR engine")) {
					ocrCalls += 1;
					const signal = options.abortSignal;
					if (!signal) {
						throw new Error("OCR request must be cancellable");
					}
					started.resolve(signal);
					const pending = Promise.withResolvers<never>();
					signal.addEventListener("abort", () => pending.reject(signal.reason), { once: true });
					return pending.promise;
				}
				return originalGenerate(options);
			});
			try {
				await createTestAiDefaults(server.db);
				await server.db
					.update(aiDefaults)
					.set({ defaultFileImageModelId: null, defaultStandardSupportsDocuments: true })
					.where(eq(aiDefaults.id, "global"));
				const { user } = await createTestUser(server.db);
				const context = createTestContext({ db: server.db, session: createMockSession(user) });
				aiMockState.nextGenerateTextOutput = {
					suggestions: [{ field: "Befund", value: "Unauffällig" }],
				};
				const stream = await call(
					fillInputsStreamHandler,
					{
						contextFiles: ["first", "second"].map((id) => ({
							data: "iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQAAAACCEkxzAAAAEklEQVQoz2P4DwUMo4xRBukMAOPT/hB1CzVqAAAAAElFTkSuQmCC",
							id,
							mimeType: "image/png",
							name: `${id}.png`,
							size: 75,
						})),
						inputFields: [{ label: "Befund", type: "string" }],
					},
					{ context, signal: caller.signal },
				);
				const first = await stream.next();
				expect(first.value).toMatchObject({
					stage: "values",
					suggestions: { Befund: { value: "Unauffällig" } },
				});
				const pending = (async () => {
					try {
						return { error: undefined, value: await stream.next() };
					} catch (error) {
						return { error, value: undefined };
					}
				})();
				const modelSignal = await started.promise;
				(abortSource === "caller" ? caller : budget).abort(
					new DOMException("Evidence stopped", "AbortError"),
				);
				const outcome = await pending;
				expect(modelSignal.aborted).toBe(true);
				expect(ocrCalls).toBe(1);
				if (abortSource === "caller") {
					expect(outcome.error).toBeDefined();
				} else {
					expect(outcome.value?.value).toMatchObject({
						citationError: true,
						stage: "complete",
						suggestions: first.value?.suggestions,
					});
				}
			} finally {
				caller.abort();
				budget.abort();
				modelSpy.mockRestore();
				timeoutSpy.mockRestore();
				delete aiMockState.nextGenerateTextOutput;
				await server.close();
			}
		},
	);

	test("returns completed autofill even when usage logging fails", async () => {
		const server = await startTestServer("fill-inputs-logging-failure");
		try {
			await createTestAiDefaults(server.db);
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			aiMockState.nextGenerateTextOutput = {
				suggestions: [
					{
						citations: [{ quote: "Unauffällig", source: 1 }],
						field: "Befund",
						value: "Unauffällig",
					},
				],
			};
			aiMockState.nextCitationOutput = { annotations: [{ field: "Befund", passages: [1] }] };
			const insertSpy = spyOn(server.db, "insert").mockImplementation(() => {
				throw new Error("Usage database unavailable");
			});
			try {
				const events: FillInputsEvent[] = [];
				for await (const event of await call(
					fillInputsStreamHandler,
					{
						inputFields: [{ label: "Befund", type: "string" }],
						textContext: { notes: "Unauffällig" },
					},
					{ context },
				)) {
					events.push(event);
				}
				expect(events).toEqual([
					{
						ocrResults: [],
						stage: "values",
						suggestions: { Befund: { value: "Unauffällig" } },
					},
					{
						ocrResults: [],
						stage: "complete",
						suggestions: {
							Befund: {
								citations: [{ quote: "Unauffällig", source: "mdscribe://input/notes" }],
								value: "Unauffällig",
							},
						},
					},
				]);
			} finally {
				insertSpy.mockRestore();
			}
		} finally {
			delete aiMockState.nextGenerateTextOutput;
			await server.close();
		}
	});

	test("enforces the autofill usage limit before OCR or generation", async () => {
		const server = await startTestServer("fill-inputs-usage-limit");
		try {
			await createTestAiDefaults(server.db);
			await server.db
				.update(aiDefaults)
				.set({ defaultStandardSupportsDocuments: false })
				.where(eq(aiDefaults.id, "global"));
			const { user } = await createTestUser(server.db);

			await server.db.insert(usageEvent).values({
				cost: "2.00",
				id: crypto.randomUUID(),
				name: AI_INPUT_FILL_EVENT_NAME,
				timestamp: new Date(),
				userId: user.id,
			});

			aiMockState.generateTextCallCount = 0;
			await expect(
				call(
					fillInputsHandler,
					{
						contextFiles: [
							{
								data: Buffer.from("test-pdf").toString("base64"),
								mimeType: "application/pdf",
								name: "befund.pdf",
								size: 8,
							},
						],
						inputFields: [{ label: "Aufnahmediagnose", type: "string" }],
						textContext: { notes: "I50.1" },
					},
					{
						context: createTestContext({
							db: server.db,
							session: createMockSession(user),
						}),
					},
				),
			).rejects.toThrow("Monatliche Nutzungsgrenze erreicht");
			expect(aiMockState.generateTextCallCount).toBe(0);
		} finally {
			await server.close();
		}
	});

	test("rejects oversized autofill payloads before provider calls", async () => {
		const server = await startTestServer("fill-inputs-payload-limit");
		try {
			const { user } = await createTestUser(server.db);
			const data = Buffer.alloc(FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes + 1).toString(
				"base64",
			);

			await expect(
				call(
					fillInputsHandler,
					{
						contextFiles: [
							{
								data,
								mimeType: "application/pdf",
								name: "zu-gross.pdf",
								size: FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes + 1,
							},
						],
						inputFields: [{ label: "Patient", type: "string" }],
					},
					{
						context: createTestContext({
							db: server.db,
							session: createMockSession(user),
						}),
					},
				),
			).rejects.toThrow("zu-gross.pdf");

			await expect(
				call(
					fillInputsHandler,
					{
						inputFields: [{ label: "Patient", type: "string" }],
						templateInformation: "x".repeat(
							FILL_INPUT_PAYLOAD_LIMITS.maxTemplateInformationCharacters + 1,
						),
					},
					{
						context: createTestContext({
							db: server.db,
							session: createMockSession(user),
						}),
					},
				),
			).rejects.toThrow(USER_MESSAGES.templateInformationTooLong);
		} finally {
			await server.close();
		}
	});

	test("stores file metadata but not raw file bytes in autofill usage events", async () => {
		const server = await startTestServer("fill-inputs-file-metadata");
		try {
			await createTestAiDefaults(server.db);
			const { user } = await createTestUser(server.db);
			const rawFile = "geheime-datei-bytes";
			const fileData = Buffer.from(rawFile).toString("base64");
			const context = createTestContext({
				db: server.db,
				session: createMockSession(user),
			});
			aiMockState.nextGenerateTextOutput = {
				suggestions: [
					{ citations: [], field: "Alter", value: 75 },
					{ citations: [], field: "Aufklärung erfolgt", value: true },
					{ citations: [], field: "Seite Punktion", value: "rechts" },
				],
			};

			const result = await call(
				fillInputsHandler,
				{
					contextFiles: [
						{
							data: fileData,
							mimeType: "application/pdf",
							name: "befund.pdf",
							size: rawFile.length,
						},
					],
					inputFields: [
						{ label: "Befund", type: "string" },
						{ label: "Alter", type: "number" },
						{ label: "Aufklärung erfolgt", type: "boolean" },
						{ label: "Herzinsuffizienz", type: "number" },
						{
							calculation: {
								components: ["Alter", "Herzinsuffizienz"],
								formula: "[Alter] + [Herzinsuffizienz]",
							},
							label: "Risikoscore",
							type: "number",
						},
						{
							description: "Punktionsseite laut Befund",
							label: "Seite Punktion",
							options: ["links", "rechts"],
							type: "switch",
						},
					],
				},
				{ context },
			);
			expect(result.suggestions).toEqual({
				Alter: { value: 75 },
				"Aufklärung erfolgt": { value: true },
				"Seite Punktion": { value: "rechts" },
			});

			const generationOptions = aiMockState.lastGenerateTextOptions as {
				model?: {
					wrappedLanguageModel?: {
						middleware?: { transform?: (text: string) => string };
					};
				};
				output?: { schema?: { safeParse: (value: unknown) => { success: boolean } } };
			};
			const outputSchema = generationOptions.output?.schema;
			const sparseSuggestions = {
				Alter: { value: 75 },
				"Aufklärung erfolgt": { value: true },
				"Seite Punktion": { value: "rechts" },
			};
			const suggestionItems = Object.entries(sparseSuggestions).map(([field, suggestion]) => ({
				field,
				...suggestion,
			}));
			expect(outputSchema?.safeParse({ suggestions: [] }).success).toBe(true);
			expect(
				outputSchema?.safeParse({
					suggestions: [...suggestionItems, { citations: [], field: "Unbekannt", value: "Wert" }],
				}).success,
			).toBe(false);
			expect(
				outputSchema?.safeParse({
					suggestions: [{ citations: [], field: "Seite Punktion", value: "mittig" }],
				}).success,
			).toBe(false);
			expect(
				outputSchema?.safeParse({
					suggestions: [{ citations: [], field: "Aufklärung erfolgt", value: "true" }],
				}).success,
			).toBe(false);
			expect(outputSchema?.safeParse({ suggestions: suggestionItems })).toMatchObject({
				data: { suggestions: suggestionItems },
				success: true,
			});
			const transform = generationOptions.model?.wrappedLanguageModel?.middleware?.transform;
			const validJson = JSON.stringify({ suggestions: [{ field: "Alter", value: 75 }] });
			expect(transform?.(`\`\`\`json\n${validJson}\n\`\`\``)).toBe(validJson);
			expect(transform?.(JSON.stringify(validJson))).toBe(validJson);

			const [event] = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_INPUT_FILL_EVENT_NAME));
			const serializedInput = JSON.stringify(event?.inputData ?? {});
			expect(serializedInput).toContain("befund.pdf");
			expect(serializedInput).not.toContain(fileData);
			expect(serializedInput).not.toContain(rawFile);
			expect(serializedInput).not.toContain("hasDescription");
			expect(serializedInput).not.toContain("optionCount");
			expect(event?.inputData).toMatchObject({
				inputFields: expect.arrayContaining([
					{
						description: "Punktionsseite laut Befund",
						label: "Seite Punktion",
						options: ["links", "rechts"],
						type: "switch",
					},
				]),
			});
			const ocrEvents = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, AI_SCRIBE_OCR_EVENT_NAME));
			const ocrEvent = ocrEvents.find(
				(entry) => (entry.metadata as Record<string, unknown>)?.promptName === "ocr:document",
			);
			expect(ocrEvent?.metadata).toMatchObject({
				promptName: "ocr:document",
			});
			const serializedOcrInput = JSON.stringify(ocrEvent?.inputData ?? {});
			expect(serializedOcrInput).toContain("befund.pdf");
			expect(serializedOcrInput).not.toContain(fileData);
			expect(serializedOcrInput).not.toContain(rawFile);
		} finally {
			await server.close();
		}
	});
});

const createPublicTestTemplate = async (db: TestServer["db"]) => {
	const { user: author } = await createTestUser(db, {
		email: `author-${crypto.randomUUID()}@test.com`,
	});
	const created = await createTestTemplate(db, author.id);
	return created.id;
};

describe("Scribe Agent section generation", () => {
	test("refuses the agent chat while the MDScribe Agent is hidden", async () => {
		const server = await startTestServer("agent-chat-hidden");
		try {
			await createTestAiDefaults(server.db);
			const { user } = await createTestUser(server.db);
			await expect(
				call(
					scribeAgentChatHandler,
					{
						messages: [{ id: "1", parts: [{ text: "Hallo", type: "text" }], role: "user" }],
						sections: [],
						templateId: await createPublicTestTemplate(server.db),
					},
					{ context: { db: server.db, session: createMockSession(user) } },
				),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
		} finally {
			await server.close();
		}
	});

	test("uses the normal scribe generation pipeline for an agent section", async () => {
		const server = await startTestServer("agent-generate-section-usage-input");
		try {
			await createTestAiDefaults(server.db);
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const templateId = await createPublicTestTemplate(server.db);
			const result = await call(
				scribeAgentGenerateSectionHandler,
				{
					formData: {
						notes: "Bitte Anamnese aus Agentenhinweis erzeugen.",
						sections: {
							befunde: "Basale Rasselgeräusche beidseits.",
							diagnosen: "I50.1 Akute Linksherzinsuffizienz",
						},
						targetSectionId: "anamnese",
					},
					preparedAttachmentText:
						'<audio_transkripte>\\n<aufnahme index="1">\\nPatient berichtet seit gestern Belastungsdyspnoe.\\n</aufnahme>\\n</audio_transkripte>\\n\\nLabor: NT-proBNP deutlich erhöht.',
					templateId,
					traceContext: { agentRunId: "agent-run-1", agentSectionId: "anamnese" },
				},
				{ context: { db: server.db, session } },
			);
			const content = result.text;

			expect(content).toBe("Generated text response");

			const [event] = await server.db
				.select()
				.from(usageEvent)
				.where(eq(usageEvent.name, "ai_scribe_generation"));

			expect(event?.metadata).toMatchObject({
				agentRunId: "agent-run-1",
				agentSectionId: "anamnese",
				endpoint: `template:${templateId}`,
				promptName: "template",
			});
			const metadata = event?.metadata as Record<string, unknown> | undefined;
			const modelConfig = metadata?.modelConfig as Record<string, unknown> | undefined;
			expect(modelConfig).toBeDefined();
			expect(modelConfig).toHaveProperty("maxTokens", 8000);
			expect(event?.inputData).toMatchObject({
				sections: {
					befunde: "Basale Rasselgeräusche beidseits.",
					diagnosen: "I50.1 Akute Linksherzinsuffizienz",
				},
				targetSectionId: "anamnese",
			});
			const inputData = event?.inputData as Record<string, unknown> | undefined;
			const notes = String(inputData?.notes ?? "");
			expect(notes).toContain("Bitte Anamnese aus Agentenhinweis erzeugen.");
			expect(notes).toContain("Patient berichtet seit gestern Belastungsdyspnoe.");
			expect(notes).toContain("Labor: NT-proBNP deutlich erhöht.");
		} finally {
			await server.close();
		}
	});
});

/**
 * Integration tests for scribe streaming handler
 *
 * These tests use mocked AI SDK (streamText) to verify:
 * - Handler authentication and authorization
 * - Usage limit enforcement
 * - Subscription checks
 * - Input validation
 * - Error handling
 */
describe("Scribe Stream Handler", () => {
	let server: TestServer;
	let templateId: string;

	beforeEach(async () => {
		server = await startTestServer("scribe-test");
		await createTestAiDefaults(server.db);
		templateId = await createPublicTestTemplate(server.db);
	});

	afterEach(async () => {
		await server?.close();
	});

	describe("Authentication & Authorization", () => {
		test("allows free-tier users without stripeCustomerId", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession({
				...user,
				stripeCustomerId: null,
			});
			const context = createTestContext({ db: server.db, session });

			const result = await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [{ text: '{"notes":"test"}', type: "text" as const }],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);

			expect(result).toBeDefined();
			expect(typeof result[Symbol.asyncIterator]).toBe("function");
		});
	});

	describe("Input Validation", () => {
		test("rejects an unknown template", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			await expect(
				call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [{ text: '{"notes":"test"}', type: "text" as const }],
								role: "user" as const,
							},
						],
						templateId: "missing-template",
					},
					{ context },
				),
			).rejects.toThrow("Template wurde nicht gefunden");
		});

		test("refuses another user's private template like an unknown one", async () => {
			const { user } = await createTestUser(server.db);
			const { user: author } = await createTestUser(server.db, { email: "author@test.com" });
			const privateTemplate = await createTestTemplate(server.db, author.id, {
				visibility: "private",
			});
			const context = createTestContext({ db: server.db, session: createMockSession(user) });

			await expect(
				call(
					scribeStreamHandler,
					{
						messages: [
							{ id: "1", parts: [{ text: '{"notes":"test"}', type: "text" }], role: "user" },
						],
						templateId: privateTemplate.id,
					},
					{ context },
				),
			).rejects.toThrow("Template wurde nicht gefunden");
		});

		test("rejects empty prompt input with helpful message", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			await expect(
				call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [
									{
										text: JSON.stringify({
											notes: "",
										}),
										type: "text" as const,
									},
								],
								role: "user" as const,
							},
						],
						templateId,
					},
					{ context },
				),
			).rejects.toThrow("Bitte füllen Sie mindestens ein Pflichtfeld aus.");
		});

		test("rejects regenerating a template section when nothing has been written", async () => {
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			// The target id alone is no input; the section's own draft would be.
			const payload = {
				notes: "",
				sections: { anamnese: " " },
				targetSectionId: "anamnese",
			};

			await expect(
				call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [{ text: JSON.stringify(payload), type: "text" as const }],
								role: "user" as const,
							},
						],
						templateId,
					},
					{ context },
				),
			).rejects.toThrow("Bitte füllen Sie mindestens ein Pflichtfeld aus.");
		});
	});

	describe("Usage Limits", () => {
		test("enforces the free tier usage limit before OCR or generation", async () => {
			const { user } = await createTestUser(server.db);
			await server.db
				.update(aiDefaults)
				.set({ defaultStandardSupportsDocuments: false })
				.where(eq(aiDefaults.id, "global"));

			// Free tier budget is $0.30/month.
			const { usageEvent: usageEventTable } = await import("@repo/database");
			await server.db.insert(usageEventTable).values({
				cost: "0.30",
				id: crypto.randomUUID(),
				name: "admin_scribe_playground",
				timestamp: new Date(),
				userId: user.id,
			});

			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			aiMockState.generateTextCallCount = 0;
			aiMockState.streamTextCallCount = 0;
			await expect(
				call(
					scribeStreamHandler,
					{
						contextFiles: [
							{
								data: Buffer.from("test-pdf").toString("base64"),
								mimeType: "application/pdf",
								name: "befund.pdf",
								size: 8,
							},
						],
						messages: [
							{
								id: "1",
								parts: [{ text: '{"notes":"test"}', type: "text" as const }],
								role: "user" as const,
							},
						],
						templateId,
					},
					{ context },
				),
			).rejects.toThrow("Monatliche Nutzungsgrenze erreicht");
			expect(aiMockState.generateTextCallCount).toBe(0);
			expect(aiMockState.streamTextCallCount).toBe(0);
		});

		test("plus subscribers have a higher monthly cost limit", async () => {
			const { user } = await createTestUser(server.db);

			// Create active subscription
			await createTestSubscription(server.db, user.id, {
				plan: "plus",
				status: "active",
			});

			// Free-tier budget is exhausted, but Plus still has room.
			const { usageEvent: usageEventTable } = await import("@repo/database");
			await server.db.insert(usageEventTable).values({
				cost: "2.00",
				id: crypto.randomUUID(),
				name: "ai_scribe_generation",
				timestamp: new Date(),
				userId: user.id,
			});

			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			// Should not throw - under plus cost budget
			// Note: Will still return a stream (mocked)
			const result = await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [
								{
									text: JSON.stringify({
										background: "test",
										notes: "test",
									}),
									type: "text" as const,
								},
							],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);

			// Should return an async iterator (stream)
			expect(result).toBeDefined();
			expect(typeof result[Symbol.asyncIterator]).toBe("function");
		});

		test("plus subscribers hit the monthly cost limit", async () => {
			const { user } = await createTestUser(server.db);

			// Create active subscription
			await createTestSubscription(server.db, user.id, {
				plan: "plus",
				status: "active",
			});

			// Plus budget is $8/month.
			const { usageEvent: usageEventTable } = await import("@repo/database");
			await server.db.insert(usageEventTable).values({
				cost: "8.00",
				id: crypto.randomUUID(),
				name: "ai_scribe_generation",
				timestamp: new Date(),
				userId: user.id,
			});

			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			await expect(
				call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [{ text: '{"notes":"test"}', type: "text" as const }],
								role: "user" as const,
							},
						],
						templateId,
					},
					{ context },
				),
			).rejects.toThrow("Monatliche Nutzungsgrenze erreicht");
		});
	});

	describe("Streaming Response", () => {
		test("streams the unchanged answer before individual validated citations and finishes last", async () => {
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const draft = "# Befund\nFieber seit gestern.\nCRP 112 mg/l.";
			const notes = "Fieber seit gestern. CRP 112 mg/l.";
			const gate = Promise.withResolvers<null>();
			aiMockState.nextStreamTextText = draft;
			aiMockState.nextCitationElements = (async function* nextCitationElements() {
				yield {
					passageId: "invented",
					quote: "Fieber seit gestern.",
					text: "Fieber seit gestern.",
					unitId: "u2",
				};
				yield {
					passageId: "p1",
					quote: "Fieber seit gestern.",
					text: "Fieber seit gestern.",
					unitId: "u2",
				};
				// Overlapping and rewritten spans must not be delivered.
				yield { passageId: "p1", quote: "Fieber seit gestern.", text: "Fieber", unitId: "u2" };
				yield { passageId: "p1", quote: "CRP 112 mg/l.", text: "CRP 42 mg/l.", unitId: "u3" };
				await gate.promise;
				yield { passageId: "p1", quote: "CRP 112 mg/l.", text: "CRP 112 mg/l.", unitId: "u3" };
			})();
			try {
				const events = await call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [{ text: JSON.stringify({ background: notes }), type: "text" }],
								role: "user",
							},
						],
						templateId,
					},
					{ context },
				);
				const iterator = events[Symbol.asyncIterator]();
				const seen: { type: string; data?: unknown; delta?: string }[] = [];
				while (true) {
					const next = await iterator.next();
					if (next.done) {
						throw new Error("Stream ended before its first citation");
					}
					seen.push(next.value);
					if (next.value.type === "data-citation") {
						break;
					}
				}
				expect(
					seen
						.filter((e) => e.type === "text-delta")
						.map((e) => e.delta)
						.join(""),
				).toBe(draft);
				expect(seen.some((e) => e.type === "text-end")).toBe(true);
				expect(seen.some((e) => e.type === "finish")).toBe(false);
				const first = seen.at(-1)?.data as ScribeCitation;
				expect(draft.slice(first.start, first.end)).toBe("Fieber seit gestern.");
				expect(first.citations).toEqual([
					{ quote: "Fieber seit gestern.", source: "mdscribe://input/background" },
				]);
				// A later element is deliberately blocked: the first citation must
				// already be delivered rather than waiting for the complete array.
				let settled = false;
				const pending = iterator.next().then((value) => {
					settled = true;
					return value;
				});
				await Bun.sleep(10);
				expect(settled).toBe(false);
				gate.resolve(null);
				const second = await pending;
				if (second.done) {
					throw new Error("Stream ended before its second citation");
				}
				expect(second.value.type).toBe("data-citation");
				seen.push(second.value);
				for await (const event of { [Symbol.asyncIterator]: () => iterator }) {
					seen.push(event);
				}
				const citations = seen
					.filter((e) => e.type === "data-citation")
					.map((e) => e.data as ScribeCitation);
				expect(citations).toHaveLength(2);
				expect(citations[1].citations.map(({ quote }) => quote)).toEqual(["CRP 112 mg/l."]);
				expect(addScribeCitations(draft, citations).replaceAll(/{%.*?%}/g, "")).toBe(draft);
				expect(seen.at(-1)?.type).toBe("finish");
				expect(seen.filter((e) => e.type === "data-citation-status").map((e) => e.data)).toEqual([
					"adding",
					"complete",
				]);
			} finally {
				gate.resolve(null);
				delete aiMockState.nextCitationElements;
				delete aiMockState.nextStreamTextText;
			}
		});

		test("cites the background with one decision-model request, dropping claims with ungrounded numbers", async () => {
			const { providerId } = await createTestAiDefaults(server.db);
			await server.db
				.update(aiProvider)
				.set({ apiKey: await encrypt("synthetic-key") })
				.where(eq(aiProvider.id, providerId));
			await createTestDecisionModel(server.db, providerId);
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const draft = "Fieber seit gestern, kein Husten. Kalium 3,4 mmol/l. Kreatinin 2,1 mg/dl.";
			const background =
				"Fieber seit gestern. Kein Husten. Kalium 3,4 mmol/l. Kreatinin 1,2 mg/dl.";
			aiMockState.nextStreamTextText = draft;
			// The LLM annotation pass must not run when the decision model answers.
			aiMockState.nextCitationElements = (async function* elements() {
				yield {
					passageId: "p1",
					quote: "Kein Husten.",
					text: draft,
					unitId: "u1",
				};
			})();
			const originalFetch = globalThis.fetch;
			let decisionCalls = 0;
			const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
				Object.assign(
					(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
						if (String(url) !== "https://openrouter.ai/api/alpha/decisions") {
							return originalFetch(url, init);
						}
						decisionCalls += 1;
						const request = JSON.parse(String(init?.body)) as {
							questions: Record<string, { instructions: string }>;
							state: string;
						};
						const passages = new Map<string, string>(
							(
								JSON.parse(request.state) as {
									sources: { passages: { id: string; text: string }[] }[];
								}
							).sources.flatMap((source) =>
								source.passages.map((passage) => [passage.id, passage.text]),
							),
						);
						// Every passage sharing a word with the claim supports it, including
						// «Kreatinin 1,2» for «Kreatinin 2,1»: the number check must drop it.
						const answers = Object.fromEntries(
							Object.entries(request.questions).map(([id, question]) => {
								const claim = /Claim: «([^»]+)»/u.exec(question.instructions)?.[1] ?? "";
								if (id.startsWith("f_")) {
									return [id, { choice: "stated", probabilities: { absent: 0.05, stated: 0.95 } }];
								}
								const passage = passages.get(id.split("_").at(-1) ?? "") ?? "";
								const shared = [...longWords(claim)].some((word) => longWords(passage).has(word));
								return [id, { noul: shared ? 0.9 : 0.05 }];
							}),
						);
						return Promise.resolve(
							Response.json({
								answers,
								model: "typesafe/jev-1.14",
								usage: { cost: 0.0001, input_tokens: 100, output_tokens: 20 },
							}),
						);
					},
					{ preconnect: originalFetch.preconnect },
				),
			);
			try {
				const events = await call(
					scribeStreamHandler,
					{
						audioFiles: [{ kind: "transcript", name: "Aufnahme 1", text: "Kalium 3,4 mmol/l" }],
						messages: [
							{
								id: "1",
								parts: [
									{
										text: JSON.stringify({ background }),
										type: "text",
									},
								],
								role: "user",
							},
						],
						templateId,
					},
					{ context },
				);
				const citations: ScribeCitation[] = [];
				for await (const event of events) {
					if (event.type === "data-citation") {
						citations.push(event.data as ScribeCitation);
					}
				}
				expect(decisionCalls).toBe(1);
				expect(
					citations.map((citation) => [
						draft.slice(citation.start, citation.end),
						citation.citations.map(({ quote, source }) => `${source} ${quote}`),
					]),
				).toEqual([
					["Fieber seit gestern", [`mdscribe://input/background ${background}`]],
					["kein Husten", [`mdscribe://input/background ${background}`]],
					["Kalium 3,4 mmol/l", [`mdscribe://input/background ${background}`]],
				]);
				expect(addScribeCitations(draft, citations).replaceAll(/\{%.*?%\}/g, "")).toBe(draft);
			} finally {
				fetchSpy.mockRestore();
				delete aiMockState.nextCitationElements;
				delete aiMockState.nextStreamTextText;
			}
		});

		test("falls back to the LLM annotation pass when the decision model fails", async () => {
			const { providerId } = await createTestAiDefaults(server.db);
			await server.db
				.update(aiProvider)
				.set({ apiKey: await encrypt("synthetic-key") })
				.where(eq(aiProvider.id, providerId));
			await createTestDecisionModel(server.db, providerId);
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const draft = "Fieber seit gestern.";
			aiMockState.nextStreamTextText = draft;
			aiMockState.nextCitationElements = (async function* elements() {
				yield { passageId: "p1", quote: draft, text: draft, unitId: "u1" };
			})();
			const originalFetch = globalThis.fetch;
			const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
				Object.assign(
					(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
						String(url) === "https://openrouter.ai/api/alpha/decisions"
							? Promise.resolve(Response.json({ error: "private provider error" }, { status: 503 }))
							: originalFetch(url, init),
					{ preconnect: originalFetch.preconnect },
				),
			);
			try {
				const events = await call(
					scribeStreamHandler,
					{
						messages: [
							{
								id: "1",
								parts: [
									{
										text: JSON.stringify({ background: draft }),
										type: "text",
									},
								],
								role: "user",
							},
						],
						templateId,
					},
					{ context },
				);
				const seen = [];
				for await (const event of events) {
					seen.push(event);
				}
				// The client keeps the last part per id, as the AI SDK does.
				const parts = new Map(
					seen.flatMap((e) => (e.type === "data-citation" ? [[e.id, e.data] as const] : [])),
				);
				expect([...parts.values()]).toEqual([
					{
						citations: [{ quote: draft, source: "mdscribe://input/background" }],
						end: draft.length,
						start: 0,
					},
				]);
				expect(seen.filter((e) => e.type === "data-citation-status").map((e) => e.data)).toEqual([
					"adding",
					"complete",
				]);
				expect(JSON.stringify(seen)).not.toContain("private provider error");
			} finally {
				fetchSpy.mockRestore();
				delete aiMockState.nextCitationElements;
				delete aiMockState.nextStreamTextText;
			}
		});

		test.each(["throw", "provider", "length", "abort", "invalid-output", "timeout"])(
			"a %s citation failure preserves the answer and previously streamed citations",
			async (mode) => {
				const { user } = await createTestUser(server.db);
				const context = createTestContext({ db: server.db, session: createMockSession(user) });
				aiMockState.nextStreamTextText = "Fieber seit gestern.";
				const failure = new Error("provider failure with sensitive details");
				const budget = new AbortController();
				const timeoutSpy =
					mode === "timeout"
						? spyOn(AbortSignal, "timeout").mockReturnValue(budget.signal)
						: undefined;
				let finishReason = "stop";
				if (mode === "length") {
					finishReason = "length";
				} else if (mode === "abort") {
					finishReason = "unknown";
				}
				aiMockState.nextCitationCompletion = {
					error: mode === "provider" ? failure : undefined,
					finishReason,
					outputError: mode === "invalid-output" ? failure : undefined,
				};
				aiMockState.nextCitationElements = (async function* nextCitationElements() {
					yield {
						passageId: "p1",
						quote: "Fieber seit gestern.",
						text: "Fieber seit gestern.",
						unitId: "u1",
					};
					if (mode === "throw") {
						throw failure;
					}
					if (mode === "timeout") {
						budget.abort(new DOMException("sensitive details", "TimeoutError"));
					}
				})();
				try {
					const events = await call(
						scribeStreamHandler,
						{
							messages: [
								{
									id: "1",
									parts: [
										{ text: JSON.stringify({ background: "Fieber seit gestern." }), type: "text" },
									],
									role: "user",
								},
							],
							templateId,
						},
						{ context },
					);
					const seen = [];
					for await (const event of events) {
						seen.push(event);
					}
					expect(
						seen
							.filter((e) => e.type === "text-delta")
							.map((e) => e.delta)
							.join(""),
					).toBe("Fieber seit gestern.");
					expect(seen.filter((e) => e.type === "data-citation")).toHaveLength(1);
					expect(seen.filter((e) => e.type === "data-citation-status").map((e) => e.data)).toEqual([
						"adding",
						"failed",
					]);
					expect(seen.some((e) => e.type === "error")).toBe(false);
					expect(seen.at(-1)).toEqual({ finishReason: "stop", type: "finish" });
					expect(JSON.stringify(seen)).not.toContain("sensitive details");
				} finally {
					timeoutSpy?.mockRestore();
					delete aiMockState.nextCitationCompletion;
					delete aiMockState.nextCitationElements;
					delete aiMockState.nextStreamTextText;
				}
			},
		);

		test("does not cite notes, the letter's own sections or audio, and skips the citation pass without evidence", async () => {
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });
			const fact = "Fieber seit gestern.";
			aiMockState.nextStreamTextText = fact;
			aiMockState.nextCitationElements = (async function* elements() {
				yield { passageId: "p1", quote: fact, text: fact, unitId: "u1" };
			})();
			try {
				const events = await call(
					scribeStreamHandler,
					{
						audioFiles: [{ kind: "transcript", name: "Aufnahme 1", text: fact }],
						messages: [
							{
								id: "1",
								parts: [
									{
										text: JSON.stringify({
											notes: fact,
											sections: { epikrise: fact },
										}),
										type: "text",
									},
								],
								role: "user",
							},
						],
						templateId,
					},
					{ context },
				);
				const seen = [];
				for await (const event of events) {
					seen.push(event);
				}
				expect(seen.some((e) => e.type.startsWith("data-citation"))).toBe(false);
				expect(seen.at(-1)).toEqual({ finishReason: "stop", type: "finish" });
			} finally {
				delete aiMockState.nextCitationElements;
				delete aiMockState.nextStreamTextText;
			}
		});

		test.each([
			{
				quote: "Diabetes mellitus Typ 2",
				source:
					"<table><tr><td>Diabetes mellitus Typ 2</td><td>Kontrolle geplant</td></tr></table>",
			},
			{
				quote: "8</td></tr><tr><td>PAWP</td><td>12",
				source: "<table><tr><td>PAWP</td><td>8</td></tr><tr><td>PAWP</td><td>12</td></tr></table>",
			},
			{
				quote: "kein Hinweis auf eine Pneumonie",
				source: "Im Verlauf kein Hinweis auf eine Pneumonie, jedoch persistierender Husten.",
			},
			{
				passageId: "p2",
				quote: "Nikotinabusus mit 35 Packyears, seit 2023 abstinent",
				source: `${"Befund. ".repeat(497)}<table><tr><td>Nikotinabusus mit 35 Packyears, seit 2023 abstinent</td></tr></table>`,
			},
		])(
			"keeps literal evidence without layout expansion: $quote",
			async ({ quote, source, passageId }) => {
				const { user } = await createTestUser(server.db);
				const context = createTestContext({ db: server.db, session: createMockSession(user) });
				const draft = "Ein belegter klinischer Fakt.";
				aiMockState.nextStreamTextText = draft;
				aiMockState.nextCitationElements = (async function* elements() {
					// A mismatched quote must not be silently replaced by its passage.
					yield {
						passageId: passageId ?? "p1",
						quote: "Nicht im Dokument",
						text: draft,
						unitId: "u1",
					};
					yield { passageId: passageId ?? "p1", quote, text: draft, unitId: "u1" };
				})();
				const events = await call(
					scribeStreamHandler,
					{
						contextFiles: [
							{
								id: "Befund Müller #1%?/",
								kind: "ocr",
								name: "Befund Müller #1%?.png",
								ocrResult: { backend: "llm", text: source },
							},
						],
						messages: [{ id: "1", parts: [{ text: "{}", type: "text" }], role: "user" }],
						templateId,
					},
					{ context },
				);
				const citations: ScribeCitation[] = [];
				for await (const event of events) {
					if (event.type === "data-citation") {
						citations.push(event.data as ScribeCitation);
					}
				}
				expect(citations).toEqual([
					{
						citations: [{ quote, source: "mdscribe://file/Befund%20M%C3%BCller%20%231%25%3F%2F" }],
						end: draft.length,
						start: 0,
					},
				]);
			},
		);

		test("returns async iterator for valid request", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			const result = await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [
								{
									text: JSON.stringify({
										background: "ECG normal, hypertension",
										notes: "Patient with chest pain",
									}),
									type: "text" as const,
								},
							],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);

			expect(result).toBeDefined();
			// The result should be an async iterator
			expect(typeof result[Symbol.asyncIterator]).toBe("function");
		});

		test("sends the saved personal context with every generation", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });
			await call(
				personalContextHandler.update,
				{ personalContext: '  Schreibe "Pat." statt "Patient".  ' },
				{ context },
			);

			expect(await call(personalContextHandler.get, undefined, { context })).toEqual({
				personalContext: 'Schreibe "Pat." statt "Patient".',
			});

			await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [{ text: '{"notes":"Thoraxschmerz"}', type: "text" as const }],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);

			const { messages } = aiMockState.lastStreamTextOptions as {
				messages: { content: string; role: string }[];
			};
			const userContent = messages.findLast((message) => message.role === "user")?.content ?? "";
			const preferences = userContent.slice(
				userContent.indexOf("<personal_preferences>"),
				userContent.indexOf("</personal_preferences>"),
			);
			expect(preferences).toContain('Schreibe "Pat." statt "Patient".');
			expect(userContent.indexOf("</user_context>")).toBeLessThan(userContent.indexOf("<notizen"));
		});

		test("Hintergrundinformationen alone are input and reach the model as <kontext>", async () => {
			const { user } = await createTestUser(server.db);
			const context = createTestContext({ db: server.db, session: createMockSession(user) });

			await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [{ text: '{"notes":"","background":"Labor: Na 139"}', type: "text" as const }],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);

			const { messages } = aiMockState.lastStreamTextOptions as {
				messages: { content: string; role: string }[];
			};
			const userContent = messages.findLast((message) => message.role === "user")?.content ?? "";
			expect(userContent).toContain('<kontext id="background">\nLabor: Na 139\n</kontext>');
			expect(userContent).not.toContain("<notizen");
		});

		test("resolves admin-configured default model", async () => {
			const { user } = await createTestUser(server.db);
			const session = createMockSession(user);
			const context = createTestContext({ db: server.db, session });

			const result = await call(
				scribeStreamHandler,
				{
					messages: [
						{
							id: "1",
							parts: [
								{
									text: JSON.stringify({
										notes: "test",
									}),
									type: "text" as const,
								},
							],
							role: "user" as const,
						},
					],
					templateId,
				},
				{ context },
			);
			expect(result).toBeDefined();
		});
	});
});
