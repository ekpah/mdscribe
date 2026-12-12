import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { aiDefaults, aiModel, aiProvider, and, eq, userAiProvider } from "@repo/database";
import type { Database } from "@repo/database";
import { database } from "@repo/database/client";
import { createGateway } from "ai";
import type { JSONValue, LanguageModel } from "ai";
import { revalidateTag, unstable_cache } from "next/cache";
import { SecureClient } from "tinfoil";

import { decrypt } from "@/lib/encryption";
import { normalizeOpenAICompatibleBaseUrl } from "@/lib/openai-compatible";
import { USER_MESSAGES } from "@/lib/user-messages";
import { isDecisionProtocol } from "@/orpc/scribe/decisions/client";
import type { DecisionTarget } from "@/orpc/scribe/decisions/client";
import type { ReasoningEffort } from "@/orpc/scribe/types";
// The plugin's adapter entry, not its index: the index's handler imports this module.
import {
	createLiveTranscriptionAdapter,
	createTranscriptionAdapter,
} from "@/plugins/audio/server/transcription";
import type {
	LiveTranscriptionAdapter,
	TranscriptionAdapter,
} from "@/plugins/audio/server/transcription";
import { getServiceProvider } from "@/providers";

export type { ReasoningEffort } from "@/orpc/scribe/types";

type ProviderProtocol = typeof aiProvider.$inferSelect.protocol;

export type DefaultModelSlot = "agent" | "file-image" | "speech-to-text" | "text";

export type MediaPreprocessStrategy = "direct" | "multimodal";

export const OPENROUTER_ROUTING_MODES = ["default", "nitro", "floor", "exacto"] as const;
export type OpenRouterRoutingMode = (typeof OPENROUTER_ROUTING_MODES)[number];

const OPENROUTER_ROUTING_MODE_SET = new Set<OpenRouterRoutingMode>(OPENROUTER_ROUTING_MODES);
const OPENROUTER_PROVIDER_SORT: Partial<Record<OpenRouterRoutingMode, string>> = {
	exacto: "exacto",
	floor: "price",
	nitro: "throughput",
};

export const normalizeOpenRouterRoutingMode = (
	value: string | null | undefined,
): OpenRouterRoutingMode =>
	OPENROUTER_ROUTING_MODE_SET.has(value as OpenRouterRoutingMode)
		? (value as OpenRouterRoutingMode)
		: "default";

export interface ResolvedModel {
	credentialSource?: "operator" | "user_byok";
	isOpenRouter: boolean;
	model: LanguageModel;
	modelName: string;
	openRouterRoutingMode: OpenRouterRoutingMode;
	providerId: string;
	providerProtocol: ProviderProtocol;
	supportedParameters: string[];
	supportsReasoning: boolean;
	transcribeAudio?: TranscriptionAdapter;
	/** Real-time session the browser streams to while recording. */
	liveTranscription?: LiveTranscriptionAdapter;
}

export interface ResolvedDefaultModelSelection {
	/** Global default generation temperature, or null to use the provider standard. */
	defaultTemperature: number | null;
	model: ResolvedModel;
	reasoningEffort: ReasoningEffort;
	slot: DefaultModelSlot;
}

/** A dedicated OCR provider (not a vision LLM) selected as the document model. */
export interface ResolvedOcrServiceSelection {
	kind: "ocr-service";
	model: {
		apiKey?: string;
		credentialSource: "operator";
		endpoint: string;
		modelName: string;
		/** Non-secret service settings from the connection. */
		options: Record<string, string>;
		providerId: string;
		providerProtocol: string;
	};
	slot: "file-image";
}

export type ResolvedOcrSelection = ResolvedDefaultModelSelection | ResolvedOcrServiceSelection;

export const isOcrServiceSelection = (
	selection: ResolvedOcrSelection,
): selection is ResolvedOcrServiceSelection =>
	"kind" in selection && selection.kind === "ocr-service";

export type MediaPlan<T = ResolvedDefaultModelSelection> =
	| { mode: "native" }
	| {
			mode: "preprocess";
			selection: T;
			strategy: MediaPreprocessStrategy;
	  };

interface GenerationStrategy {
	files?: MediaPlan<ResolvedOcrSelection>;
	generation: ResolvedDefaultModelSelection;
}

export interface AgentGenerationStrategy extends GenerationStrategy {
	usesStandardModel: boolean;
}

type AiModelRow = typeof aiModel.$inferSelect;
type AiProviderRow = typeof aiProvider.$inferSelect;
type AiDefaultsRow = typeof aiDefaults.$inferSelect;
interface AiModelProviderRows {
	model: AiModelRow;
	provider: AiProviderRow;
}
interface CachedValue<T> {
	expiresAt: number;
	promise: Promise<T>;
}

const AI_PROVIDER_RESOLUTION_CACHE_TAG = "ai-provider-resolution";
const RESOLUTION_CACHE_REVALIDATE_SECONDS = 60;
const RESOLUTION_CACHE_TTL_MS = RESOLUTION_CACHE_REVALIDATE_SECONDS * 1000;
const isResolutionCacheDisabled = () => process.env.NODE_ENV === "test";

const languageModelCache = new Map<string, CachedValue<LanguageModel>>();

const getProcessCachedValue = <T>(
	cacheKey: string,
	cache: Map<string, CachedValue<T>>,
	load: () => Promise<T>,
): Promise<T> => {
	if (isResolutionCacheDisabled()) {
		return load();
	}

	const now = Date.now();
	const cached = cache.get(cacheKey);
	if (cached && cached.expiresAt > now) {
		return cached.promise;
	}

	const promise = (async () => {
		try {
			return await load();
		} catch (error) {
			cache.delete(cacheKey);
			throw error;
		}
	})();
	cache.set(cacheKey, {
		expiresAt: now + RESOLUTION_CACHE_TTL_MS,
		promise,
	});
	return promise;
};

export const modelAllowsReasoningOptions = (
	model: Pick<ResolvedModel, "supportedParameters" | "supportsReasoning">,
): boolean => model.supportsReasoning || model.supportedParameters.length === 0;

const REASONING_EFFORTS = new Set<ReasoningEffort>([
	"none",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
]);

export const normalizeReasoningEffort = (value: string | null | undefined): ReasoningEffort =>
	REASONING_EFFORTS.has(value as ReasoningEffort) ? (value as ReasoningEffort) : "none";

/**
 * Clears every layer of the provider-resolution cache after an admin write.
 *
 * Note the asymmetry: `revalidateTag` purges the Next Data Cache coherently
 * across all instances/containers, but the process-level `Map`s
 * (`languageModelCache`) are only cleared in the *local* process. Other
 * workers keep serving stale `LanguageModel` client objects until their
 * `RESOLUTION_CACHE_TTL_MS` entry expires — so the TTL is the real
 * cross-instance consistency bound for the non-serializable clients.
 * Acceptable because admin config changes are rare; do not assume this call
 * gives read-your-writes semantics cluster-wide.
 */
export const invalidateAiProviderResolutionCaches = (): void => {
	languageModelCache.clear();
	try {
		revalidateTag(AI_PROVIDER_RESOLUTION_CACHE_TAG, "max");
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const isMissingCacheContext = message.includes("static generation store missing");
		if (
			process.env.NODE_ENV === "test" ||
			(process.env.NODE_ENV !== "production" && isMissingCacheContext)
		) {
			return;
		}

		console.error("Failed to revalidate AI provider resolution cache:", error);
	}
};

/**
 * Tinfoil providers are cached per credential set because `SecureClient`
 * performs the enclave attestation handshake (hardware signature checks plus
 * code provenance) before returning; reusing the instance keeps that cost off
 * the per-request path. Rejected handshakes are evicted so the next request
 * retries instead of caching the failure.
 */
type TinfoilProvider = ReturnType<typeof createOpenAICompatible>;

const tinfoilProviderCache = new Map<string, Promise<TinfoilProvider>>();

const getTinfoilCacheKey = (apiKey: string | undefined, baseUrl: string | null): string =>
	`${apiKey ?? ""}:${baseUrl ?? ""}`;

const createTinfoilProvider = async (
	apiKey: string | undefined,
	baseUrl: string | null,
): Promise<TinfoilProvider> => {
	const resolvedApiKey = apiKey ?? process.env.TINFOIL_API_KEY;
	if (!resolvedApiKey) {
		throw new Error("Tinfoil API key is required");
	}

	const secureClient = new SecureClient(baseUrl ? { baseURL: baseUrl } : {});
	await secureClient.ready();
	const secureBaseUrl = secureClient.getBaseURL();
	if (!secureBaseUrl) {
		throw new Error("Tinfoil secure client did not resolve a base URL");
	}

	// Compose Tinfoil's public verified transport with the OpenAI-compatible
	// adapter, so Tinfoil models work like other OpenAI-compatible models.
	return createOpenAICompatible({
		apiKey: resolvedApiKey,
		baseURL: secureBaseUrl,
		fetch: secureClient.fetch,
		name: "tinfoil",
	});
};

const getTinfoilProvider = (
	apiKey: string | undefined,
	baseUrl: string | null,
): Promise<TinfoilProvider> => {
	const cacheKey = getTinfoilCacheKey(apiKey, baseUrl);
	const cached = tinfoilProviderCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const created = (async () => {
		try {
			return await createTinfoilProvider(apiKey, baseUrl);
		} catch (error) {
			tinfoilProviderCache.delete(cacheKey);
			throw error;
		}
	})();
	tinfoilProviderCache.set(cacheKey, created);
	return created;
};

const isTranscriptionService = (protocol: string) =>
	getServiceProvider(protocol)?.kind === "transcription";

/**
 * Speech-to-text services have no chat model. Their resolved model only
 * carries `transcribeAudio`; any prompted use fails with a clear error.
 */
const createTranscriptionOnlyModel = (protocol: string, modelId: string): LanguageModel => {
	const unsupported = () =>
		Promise.reject(new Error(`${protocol} ist ein reiner Transkriptionsdienst.`));
	return {
		doGenerate: unsupported,
		doStream: unsupported,
		modelId,
		provider: protocol,
		specificationVersion: "v3",
		supportedUrls: {},
	};
};

const createProviderModelUncached = async (
	protocol: string,
	modelId: string,
	apiKey: string | undefined,
	baseUrl: string | null,
	isUserCredential = false,
): Promise<LanguageModel> => {
	if (isTranscriptionService(protocol)) {
		return createTranscriptionOnlyModel(protocol, modelId);
	}
	switch (protocol) {
		case "vercel-ai-gateway": {
			const provider = createGateway({
				apiKey: apiKey ?? "",
				...(baseUrl ? { baseURL: baseUrl } : {}),
			});
			return provider(modelId);
		}
		case "openrouter": {
			const provider = createOpenRouter({ apiKey: apiKey ?? "" });
			return provider(modelId);
		}
		case "tinfoil": {
			const provider = isUserCredential
				? await createTinfoilProvider(apiKey, baseUrl)
				: await getTinfoilProvider(apiKey, baseUrl);
			return provider(modelId);
		}
		case "openai": {
			const provider = createOpenAI({ apiKey: apiKey ?? "" });
			return provider(modelId);
		}
		case "anthropic": {
			const provider = createAnthropic({ apiKey: apiKey ?? "" });
			return provider(modelId);
		}
		case "openai-compatible": {
			if (!baseUrl) {
				throw new Error("OpenAI-compatible provider is missing a base URL");
			}
			const provider = createOpenAICompatible({
				apiKey: apiKey ?? "placeholder",
				baseURL: normalizeOpenAICompatibleBaseUrl(baseUrl),
				name: "custom",
			});
			return provider(modelId);
		}
		case "workers-ai": {
			if (!baseUrl) {
				throw new Error("Workers AI provider is missing its account base URL");
			}
			// Workers AI serves its text generation models via Chat Completions at `/ai/v1`.
			const provider = createOpenAICompatible({
				apiKey: apiKey ?? "",
				baseURL: baseUrl,
				name: "workers-ai",
			});
			return provider(modelId);
		}
		default: {
			throw new Error(`Unknown provider protocol: ${protocol}`);
		}
	}
};

const createProviderModel = (
	cacheKey: string,
	protocol: string,
	modelId: string,
	apiKey: string | undefined,
	baseUrl: string | null,
): Promise<LanguageModel> =>
	getProcessCachedValue(cacheKey, languageModelCache, () =>
		createProviderModelUncached(protocol, modelId, apiKey, baseUrl),
	);

const resolveProviderCredentials = async (
	provider: AiProviderRow,
	options?: { db: Database; userId: string },
) => {
	const userCredential =
		options && provider.byokEnabled
			? await options.db.query.userAiProvider.findFirst({
					where: and(
						eq(userAiProvider.providerId, provider.id),
						eq(userAiProvider.userId, options.userId),
						eq(userAiProvider.enabled, true),
					),
				})
			: null;
	const isUserCredential = Boolean(userCredential);
	const encryptedApiKey = userCredential?.apiKey ?? provider.apiKey;
	const apiKey = encryptedApiKey ? await decrypt(encryptedApiKey) : undefined;
	return {
		apiKey,
		credentialSource: isUserCredential ? ("user_byok" as const) : ("operator" as const),
	};
};

/**
 * Fills `{key}` placeholders in the base URL from provider options, so stored
 * URLs stay templates (e.g. Workers AI's `{accountId}`), like pi-ai's.
 */
const expandProviderBaseUrl = (
	provider: Pick<AiProviderRow, "baseUrl" | "options">,
): string | null =>
	provider.baseUrl?.replaceAll(/\{(\w+)\}/g, (_match, key: string) => {
		const value = provider.options[key];
		if (!value) {
			throw new Error(`Provider option "${key}" is missing`);
		}
		return encodeURIComponent(value);
	}) ?? null;

export interface DecisionModelSelection extends DecisionTarget {
	credentialSource: "operator" | "user_byok";
	providerId: string;
}

/**
 * The optional decision model answers finite questions (choice, box, yes/no)
 * through OpenRouter, Workers AI (Clef) or OpenAI. It is not a chat model and never generates
 * text. Without a configured model, callers keep their LLM-only behavior.
 */
export const resolveDecisionModel = async (
	db: Database,
	userId: string,
): Promise<DecisionModelSelection | null> => {
	const defaults = await db.query.aiDefaults.findFirst({ where: eq(aiDefaults.id, "global") });
	if (!defaults?.defaultDecisionModelId) {
		return null;
	}
	const model = await db.query.aiModel.findFirst({
		where: eq(aiModel.id, defaults.defaultDecisionModelId),
		with: { provider: true },
	});
	if (model?.kind !== "decision" || !isDecisionProtocol(model.provider.protocol)) {
		throw new Error("Das Entscheidungsmodell ist nicht verfügbar.");
	}
	const credentials = await resolveProviderCredentials(model.provider, { db, userId });
	if (!credentials.apiKey) {
		throw new Error("Für das Entscheidungsmodell fehlt der API-Schlüssel.");
	}
	return {
		apiKey: credentials.apiKey,
		baseUrl: expandProviderBaseUrl(model.provider),
		cost: model.cost,
		credentialSource: credentials.credentialSource,
		modelId: model.modelId,
		protocol: model.provider.protocol,
		providerId: model.provider.id,
	};
};

const buildResolvedModel = async (
	model: AiModelRow,
	provider: AiProviderRow,
	options?: { db: Database; userId: string },
): Promise<ResolvedModel> => {
	const { apiKey, credentialSource } = await resolveProviderCredentials(provider, options);
	const baseUrl = expandProviderBaseUrl(provider);
	const isUserCredential = credentialSource === "user_byok";
	const languageModel = isUserCredential
		? await createProviderModelUncached(provider.protocol, model.modelId, apiKey, baseUrl, true)
		: await createProviderModel(
				`provider-model:${provider.id}:${model.id}`,
				provider.protocol,
				model.modelId,
				apiKey,
				baseUrl,
			);
	const transcribeAudio = createTranscriptionAdapter({
		apiKey,
		baseUrl,
		isUserCredential,
		modelId: model.modelId,
		options: provider.options,
		protocol: provider.protocol,
	});
	const liveTranscription = createLiveTranscriptionAdapter({
		apiKey,
		baseUrl,
		modelId: model.modelId,
		options: provider.options,
		protocol: provider.protocol,
	});
	const supportedParameters = model.supportedParameters ?? [];

	return {
		credentialSource,
		isOpenRouter: provider.protocol === "openrouter",
		model: languageModel,
		modelName: model.modelId,
		openRouterRoutingMode: normalizeOpenRouterRoutingMode(model.options.openRouterRoutingMode),
		providerId: provider.id,
		providerProtocol: provider.protocol,
		supportedParameters,
		supportsReasoning: model.supportsReasoning || supportedParameters.includes("reasoning"),
		...(transcribeAudio ? { transcribeAudio } : {}),
		...(liveTranscription ? { liveTranscription } : {}),
	};
};

const getModelProviderRowsByRecordIdUncached = async (
	modelRecordId: string,
	db: Database,
): Promise<AiModelProviderRows> => {
	const rows = await db
		.select({
			model: aiModel,
			provider: aiProvider,
		})
		.from(aiModel)
		.innerJoin(aiProvider, eq(aiModel.providerId, aiProvider.id))
		.where(eq(aiModel.id, modelRecordId))
		.limit(1);

	const [row] = rows;
	if (!row) {
		throw new Error(USER_MESSAGES.modelUnavailable);
	}

	return row;
};

/**
 * Production (cached) path for model+provider lookup. Uses the singleton
 * `database` import, NOT the caller-supplied `db`, because Next's data cache
 * must only key on serializable arguments. In production `context.db` resolves
 * to this same singleton via `dbProviderMiddleware`, so the two are equivalent.
 *
 * The `db` parameter on the public resolvers is therefore only honored on
 * the *uncached* path (tests, where `NODE_ENV === "test"` disables the cache
 * and injects a fresh per-test database). It is intentionally ignored here.
 */
const getCachedModelProviderRowsByRecordId = unstable_cache(
	(modelRecordId: string): Promise<AiModelProviderRows> =>
		getModelProviderRowsByRecordIdUncached(modelRecordId, database),
	["ai-provider-resolution", "model-provider-by-record-id"],
	{
		revalidate: RESOLUTION_CACHE_REVALIDATE_SECONDS,
		tags: [AI_PROVIDER_RESOLUTION_CACHE_TAG],
	},
);

const getModelProviderRowsByRecordId = (
	modelRecordId: string,
	db: Database,
): Promise<AiModelProviderRows> => {
	if (isResolutionCacheDisabled()) {
		return getModelProviderRowsByRecordIdUncached(modelRecordId, db);
	}

	return getCachedModelProviderRowsByRecordId(modelRecordId);
};

export const resolveModelByRecordId = async (
	modelRecordId: string,
	db: Database,
	userId?: string,
): Promise<ResolvedModel> => {
	const row = await getModelProviderRowsByRecordId(modelRecordId, db);
	return buildResolvedModel(row.model, row.provider, userId ? { db, userId } : undefined);
};

const getModelProviderRowsByProviderModelIdUncached = async (
	providerId: string,
	modelId: string,
	db: Database,
): Promise<AiModelProviderRows> => {
	const provider = await db.query.aiProvider.findFirst({
		where: eq(aiProvider.id, providerId),
	});
	if (!provider) {
		throw new Error("Provider not found");
	}

	const model = await db.query.aiModel.findFirst({
		where: and(eq(aiModel.providerId, providerId), eq(aiModel.modelId, modelId)),
	});

	if (model) {
		return { model, provider };
	}

	throw new Error(USER_MESSAGES.modelUnavailable);
};

const getCachedModelProviderRowsByProviderModelId = unstable_cache(
	(providerId: string, modelId: string): Promise<AiModelProviderRows> =>
		getModelProviderRowsByProviderModelIdUncached(providerId, modelId, database),
	["ai-provider-resolution", "model-provider-by-provider-model-id"],
	{
		revalidate: RESOLUTION_CACHE_REVALIDATE_SECONDS,
		tags: [AI_PROVIDER_RESOLUTION_CACHE_TAG],
	},
);

const getModelProviderRowsByProviderModelId = (
	providerId: string,
	modelId: string,
	db: Database,
): Promise<AiModelProviderRows> => {
	if (isResolutionCacheDisabled()) {
		return getModelProviderRowsByProviderModelIdUncached(providerId, modelId, db);
	}

	return getCachedModelProviderRowsByProviderModelId(providerId, modelId);
};

const getDefaultsUncached = async (db: Database): Promise<AiDefaultsRow> => {
	const defaults = await db.query.aiDefaults.findFirst({
		where: eq(aiDefaults.id, "global"),
	});

	if (!defaults) {
		throw new Error(USER_MESSAGES.modelUnavailable);
	}

	return defaults;
};

export const resolveProviderModel = async (
	providerId: string,
	modelId: string,
	db: Database,
	userId?: string,
): Promise<ResolvedModel> => {
	const row = await getModelProviderRowsByProviderModelId(providerId, modelId, db);
	return buildResolvedModel(row.model, row.provider, userId ? { db, userId } : undefined);
};

// Defaults are tiny and admin-driven. Do not route them through
// `unstable_cache`: a stale default model can be selected for a long-running
// agent run while its later tool calls resolve the updated model.
const getDefaults = (db: Database): Promise<AiDefaultsRow> => getDefaultsUncached(db);

const getDefaultModelRecordId = (
	defaults: AiDefaultsRow,
	slot: DefaultModelSlot,
): string | null => {
	switch (slot) {
		case "agent": {
			return defaults.defaultAgentModelId;
		}
		case "file-image": {
			return defaults.defaultFileImageModelId;
		}
		case "speech-to-text": {
			return defaults.defaultSpeechToTextModelId;
		}
		case "text": {
			return defaults.defaultTextModelId;
		}
		default: {
			return null;
		}
	}
};

const getDefaultReasoningEffort = (
	defaults: AiDefaultsRow,
	slot: DefaultModelSlot,
): ReasoningEffort => {
	switch (slot) {
		case "agent": {
			return normalizeReasoningEffort(defaults.defaultAgentReasoningEffort);
		}
		case "file-image": {
			return normalizeReasoningEffort(defaults.defaultFileImageReasoningEffort);
		}
		case "speech-to-text": {
			return normalizeReasoningEffort(defaults.defaultSpeechToTextReasoningEffort);
		}
		case "text": {
			return normalizeReasoningEffort(defaults.defaultTextReasoningEffort);
		}
		default: {
			return "none";
		}
	}
};

const getDefaultTemperature = (defaults: AiDefaultsRow, slot: DefaultModelSlot): number | null => {
	switch (slot) {
		case "agent": {
			return defaults.defaultAgentTemperature ?? null;
		}
		case "file-image": {
			return defaults.defaultFileImageTemperature ?? null;
		}
		case "speech-to-text": {
			return defaults.defaultSpeechToTextTemperature ?? null;
		}
		case "text": {
			return defaults.defaultTextTemperature ?? null;
		}
		default: {
			return null;
		}
	}
};

const buildDefaultSelection = async (
	db: Database,
	defaults: AiDefaultsRow,
	slot: DefaultModelSlot,
	userId?: string,
): Promise<ResolvedDefaultModelSelection> => {
	const modelRecordId = getDefaultModelRecordId(defaults, slot);
	if (!modelRecordId) {
		throw new Error(USER_MESSAGES.modelUnavailable);
	}

	return {
		defaultTemperature: getDefaultTemperature(defaults, slot),
		model: await resolveModelByRecordId(modelRecordId, db, userId),
		reasoningEffort: getDefaultReasoningEffort(defaults, slot),
		slot,
	};
};

export const resolveDefaultModel = async (
	db: Database,
	slot: DefaultModelSlot,
	userId?: string,
): Promise<ResolvedDefaultModelSelection> => {
	const defaults = await getDefaults(db);
	return buildDefaultSelection(db, defaults, slot, userId);
};

const buildOcrSelection = async (
	db: Database,
	defaults: AiDefaultsRow,
	userId?: string,
): Promise<ResolvedOcrSelection> => {
	if (!defaults.defaultFileImageModelId) {
		throw new Error(USER_MESSAGES.modelUnavailable);
	}
	const { model, provider } = await getModelProviderRowsByRecordId(
		defaults.defaultFileImageModelId,
		db,
	);
	if (getServiceProvider(provider.protocol)?.kind !== "ocr") {
		return buildDefaultSelection(db, defaults, "file-image", userId);
	}
	if (!provider.baseUrl) {
		throw new Error("OCR service endpoint is missing");
	}
	return {
		kind: "ocr-service",
		model: {
			apiKey: provider.apiKey ? await decrypt(provider.apiKey) : undefined,
			credentialSource: "operator",
			endpoint: provider.baseUrl,
			modelName: `${provider.name}/${model.modelId}`,
			options: provider.options,
			providerId: provider.id,
			providerProtocol: provider.protocol,
		},
		slot: "file-image",
	};
};

export const resolveOcrSelection = async (
	db: Database,
	userId?: string,
): Promise<ResolvedOcrSelection> => buildOcrSelection(db, await getDefaults(db), userId);

const normalizeMediaPreprocessStrategy = (
	value: string | null | undefined,
	fallback: MediaPreprocessStrategy,
): MediaPreprocessStrategy => (value === "direct" || value === "multimodal" ? value : fallback);

/** Dedicated speech-to-text services only have their direct endpoint. */
const buildSpeechToTextPlan = async (
	db: Database,
	defaults: AiDefaultsRow,
	userId?: string,
): Promise<{ selection: ResolvedDefaultModelSelection; strategy: MediaPreprocessStrategy }> => {
	const selection = await buildDefaultSelection(db, defaults, "speech-to-text", userId);
	return {
		selection,
		strategy: isTranscriptionService(selection.model.providerProtocol)
			? "direct"
			: normalizeMediaPreprocessStrategy(defaults.defaultSpeechToTextMode, "direct"),
	};
};

export interface ResolvedTranscriptionSelection {
	selection: ResolvedDefaultModelSelection;
	strategy: MediaPreprocessStrategy;
}

/**
 * The audio plugin's transcription engine: the speech-to-text slot, else an
 * audio-capable standard model prompted to transcribe; null when neither is
 * set. Either way only its text reaches generation.
 */
export const resolveTranscriptionSelection = async (
	db: Database,
	userId?: string,
): Promise<ResolvedTranscriptionSelection | null> => {
	const defaults = await getDefaults(db);
	if (defaults.defaultSpeechToTextModelId) {
		return buildSpeechToTextPlan(db, defaults, userId);
	}
	if (defaults.defaultStandardSupportsAudio) {
		return {
			selection: await buildDefaultSelection(db, defaults, "text", userId),
			strategy: "multimodal",
		};
	}
	return null;
};

/**
 * Resolves the global model strategy for a generation request.
 *
 * The standard (text) model produces the final answer. A selected document
 * model always handles files; native vision is used only without that slot.
 * Audio never reaches generation: the audio plugin submits transcripts.
 */
export const resolveGenerationStrategy = async (
	db: Database,
	options: { hasFiles?: boolean; userId?: string },
): Promise<GenerationStrategy> => {
	const defaults = await getDefaults(db);
	const { userId } = options;

	const buildFilesPlan = async (): Promise<MediaPlan<ResolvedOcrSelection>> => {
		if (!defaults.defaultFileImageModelId && defaults.defaultStandardSupportsDocuments) {
			return { mode: "native" };
		}
		return {
			mode: "preprocess",
			selection: await buildOcrSelection(db, defaults, userId),
			strategy: "multimodal",
		};
	};

	const [files, generation] = await Promise.all([
		options.hasFiles ? buildFilesPlan() : Promise.resolve(null),
		buildDefaultSelection(db, defaults, "text", userId),
	]);

	return {
		...(files ? { files } : {}),
		generation,
	};
};

/**
 * Resolves the documentation-agent model. The standard model can explicitly
 * cover the agent; otherwise the dedicated MDScribe Agent slot becomes the
 * generator and declares its own native document capability.
 */
export const resolveAgentGenerationStrategy = async (
	db: Database,
	options: { hasFiles?: boolean; userId?: string },
): Promise<AgentGenerationStrategy> => {
	const defaults = await getDefaults(db);
	const { userId } = options;
	const usesStandardModel = defaults.defaultStandardSupportsAgent;
	const supportsDocuments = usesStandardModel
		? defaults.defaultStandardSupportsDocuments
		: defaults.defaultAgentSupportsDocuments;

	const buildFilesPlan = async (): Promise<MediaPlan<ResolvedOcrSelection>> => {
		if (!defaults.defaultFileImageModelId && supportsDocuments) {
			return { mode: "native" };
		}
		return {
			mode: "preprocess",
			selection: await buildOcrSelection(db, defaults, userId),
			strategy: "multimodal",
		};
	};

	const [generation, files] = await Promise.all([
		buildDefaultSelection(db, defaults, usesStandardModel ? "text" : "agent", userId),
		options.hasFiles ? buildFilesPlan() : Promise.resolve(null),
	]);

	return {
		...(files ? { files } : {}),
		generation,
		usesStandardModel,
	};
};

export const isGenerationStrategyFullyByok = (strategy: GenerationStrategy): boolean => {
	if (strategy.generation.model.credentialSource !== "user_byok") {
		return false;
	}
	const plan = strategy.files;
	return !(plan?.mode === "preprocess" && plan.selection.model.credentialSource !== "user_byok");
};

/**
 * Thinking-token budgets for Anthropic models that take one, approximating the
 * effort scale of the other protocols (Anthropic enforces a minimum of 1024).
 */
const ANTHROPIC_THINKING_BUDGET_TOKENS: Record<Exclude<ReasoningEffort, "none">, number> = {
	high: 16_384,
	low: 4096,
	medium: 8192,
	minimal: 2048,
	xhigh: 32_000,
};

/**
 * Reasoning and provider settings for one model call; spread it into
 * `generateText` or `streamText`. `reasoning` is AI SDK 7's provider-neutral
 * effort, which each provider maps to its own request (and to the efforts the
 * model supports); `providerOptions` holds what it cannot express.
 */
export interface ModelCallOptions {
	providerOptions?: Record<string, Record<string, JSONValue>>;
	reasoning?: Exclude<ReasoningEffort, "none">;
}

// oxlint-disable-next-line complexity -- each protocol owns its request options
export const buildCallOptions = ({
	includeUsage,
	model,
	openRouterReasoningEffort,
	reasoningEffort,
	userId,
	zdr,
}: {
	includeUsage?: boolean;
	model: ResolvedModel;
	openRouterReasoningEffort?: ReasoningEffort;
	reasoningEffort?: ReasoningEffort;
	userId?: string;
	zdr?: boolean;
}): ModelCallOptions => {
	const normalizedReasoningEffort = normalizeReasoningEffort(reasoningEffort);
	const effectiveReasoningEffort =
		modelAllowsReasoningOptions(model) && normalizedReasoningEffort !== "none"
			? normalizedReasoningEffort
			: undefined;
	const reasoning = effectiveReasoningEffort ? { reasoning: effectiveReasoningEffort } : {};
	// Anthropic models that still take a thinking budget get these fixed budgets;
	// the SDK's own budget can use most of the output limit and cut the answer
	// short. Adaptive-thinking models replace the budget and use `reasoning`.
	const anthropicThinking = effectiveReasoningEffort
		? {
				thinking: {
					budgetTokens: ANTHROPIC_THINKING_BUDGET_TOKENS[effectiveReasoningEffort],
					type: "enabled" as const,
				},
			}
		: undefined;

	switch (model.providerProtocol) {
		case "vercel-ai-gateway": {
			return {
				...reasoning,
				providerOptions: {
					gateway: {
						...(userId ? { user: userId } : {}),
						...(zdr ? { zeroDataRetention: true } : {}),
					},
					...(anthropicThinking && model.modelName.startsWith("anthropic/")
						? { anthropic: anthropicThinking }
						: {}),
				},
			};
		}
		case "openrouter": {
			// The OpenRouter provider ignores the top-level `reasoning` option.
			const providerSort = OPENROUTER_PROVIDER_SORT[model.openRouterRoutingMode];
			const resolvedReasoningEffort = effectiveReasoningEffort ?? openRouterReasoningEffort;
			return {
				providerOptions: {
					openrouter: {
						...(providerSort ? { provider: { sort: providerSort } } : {}),
						...(includeUsage ? { usage: { include: true } } : {}),
						...(userId ? { user: userId } : {}),
						...(resolvedReasoningEffort ? { reasoning: { effort: resolvedReasoningEffort } } : {}),
					},
				},
			};
		}
		case "tinfoil":
		case "openai-compatible":
		case "workers-ai":
		case "openai": {
			const isOpenAI = model.providerProtocol === "openai";
			const options = {
				...(userId ? { user: userId } : {}),
				// @ai-sdk/openai 4 requests detailed reasoning summaries whenever reasoning
				// is on; null keeps the earlier behavior of not requesting them.
				...(effectiveReasoningEffort && isOpenAI ? { reasoningSummary: null } : {}),
			};
			return {
				...reasoning,
				// The generic `openaiCompatible` key applies regardless of the
				// provider's registered name (`tinfoil`, `custom`, ...).
				...(Object.keys(options).length > 0
					? { providerOptions: { [isOpenAI ? "openai" : "openaiCompatible"]: options } }
					: {}),
			};
		}
		case "anthropic": {
			return anthropicThinking
				? { ...reasoning, providerOptions: { anthropic: anthropicThinking } }
				: {};
		}
		default: {
			return {};
		}
	}
};
