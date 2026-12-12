import { afterEach, beforeEach, expect, test } from "bun:test";

import type { Database } from "@repo/database";
import {
	aiDefaults,
	aiModel,
	aiProvider,
	subscription,
	template,
	user,
} from "@repo/database/schema";

import { env } from "@/env";
import { decrypt } from "@/lib/encryption";

import { seedDatabase } from "../../scripts/seed";
import { startTestServer } from "../setup";

// OCR providers (Mistral OCR, Privatemode) are covered separately.
const isOcrRow = ({ id, providerId }: { id: string; providerId?: string }) =>
	(providerId ?? id).endsWith("-ocr");
const selectProviders = async (db: Database) => {
	const rows = await db.select().from(aiProvider);
	return rows.filter((row) => !isOcrRow(row));
};
const selectModels = async (db: Database) => {
	const rows = await db.select().from(aiModel);
	return rows.filter((row) => !isOcrRow(row));
};

const providerVariables = [
	"OPENROUTER_API_KEY",
	"ANTHROPIC_API_KEY",
	"OPENAI_API_KEY",
	"MISTRAL_API_KEY",
	"TINFOIL_API_KEY",
];
const ocrVariables = ["PRIVATEMODE_API_KEY", "DATALAB_API_KEY"];
const cortiVariables = ["CORTI_CLIENT_ID", "CORTI_CLIENT_SECRET", "CORTI_ENVIRONMENT"];
const variables = [
	...providerVariables,
	...ocrVariables,
	...cortiVariables,
	...providerVariables.map((name) => name.toLowerCase()),
	"NODE_ENV",
	"BETTER_AUTH_SECRET",
	"MDSCRIBE_ALLOW_DEV_SEED",
	"MDSCRIBE_SKIP_AI_SEED",
];
const seedState = globalThis as unknown as { seeded?: boolean };
let saved: (string | undefined)[];
let previousSeeded: boolean | undefined;
beforeEach(() => {
	saved = variables.map((name) => process.env[name]);
	previousSeeded = seedState.seeded;
	seedState.seeded = false;
	for (const name of variables) {
		Reflect.deleteProperty(process.env, name);
	}
	Reflect.set(process.env, "NODE_ENV", "development");
	process.env.MDSCRIBE_ALLOW_DEV_SEED = "1";
	process.env.BETTER_AUTH_SECRET = env.BETTER_AUTH_SECRET;
});
afterEach(() => {
	for (const [index, name] of variables.entries()) {
		if (saved[index] === undefined) {
			Reflect.deleteProperty(process.env, name);
		} else {
			process.env[name] = saved[index];
		}
	}
	seedState.seeded = previousSeeded;
});

test("requires explicit development opt-in", async () => {
	delete process.env.MDSCRIBE_ALLOW_DEV_SEED;
	await seedDatabase({} as Database);
	process.env.MDSCRIBE_ALLOW_DEV_SEED = "1";
	Reflect.set(process.env, "NODE_ENV", "production");
	await expect(seedDatabase({} as Database)).rejects.toThrow("NODE_ENV=development");
});

test("seeds Plus for the test account and backfills snapshots without resetting its usage period", async () => {
	const { db } = await startTestServer("database-seed-plus");
	await seedDatabase(db);
	const [testUser] = await db.select().from(user);
	const [plus] = await db.select().from(subscription);
	expect(testUser.email).toBe("test@test.com");
	expect(plus).toMatchObject({
		plan: "plus",
		referenceId: testUser.id,
		status: "active",
		stripeSubscriptionId: null,
	});
	expect(plus.periodStart).toBeInstanceOf(Date);
	await seedDatabase(db);
	expect(await db.select().from(subscription)).toEqual([plus]);

	// Old snapshots already have a user, and resume/HMR may have marked them seeded.
	await db.delete(subscription);
	await seedDatabase(db);
	expect(await db.select().from(subscription)).toHaveLength(1);
	seedState.seeded = false;
	await seedDatabase(db);
	expect(await db.select().from(subscription)).toHaveLength(1);
});

test("seeds all available providers, Gemini defaults, and preserves admin choices on repeat", async () => {
	const { db } = await startTestServer("database-seed");
	for (const variable of providerVariables) {
		process.env[variable] = ` test-${variable} `;
	}
	await seedDatabase(db);
	const providers = await selectProviders(db);
	expect(providers.map(({ name, protocol, baseUrl }) => [name, protocol, baseUrl])).toEqual([
		["OpenRouter", "openrouter", "https://openrouter.ai/api/v1"],
		["Anthropic", "anthropic", "https://api.anthropic.com/v1"],
		["OpenAI", "openai", "https://api.openai.com/v1"],
		["Mistral", "openai-compatible", "https://api.mistral.ai/v1"],
		["Tinfoil", "tinfoil", "https://inference.tinfoil.sh/v1"],
	]);
	for (const [index, provider] of providers.entries()) {
		expect(await decrypt(provider.apiKey ?? "")).toBe(`test-${providerVariables[index]}`);
	}
	const seededModels = await selectModels(db);
	const model = seededModels.find(({ modelId }) => modelId === "google/gemini-3.8-flash");
	const decisionModel = seededModels.find(({ kind }) => kind === "decision");
	const speechModel = seededModels.find(({ modelId }) => modelId === "microsoft/mai-transcribe-2");
	expect(decisionModel?.modelId).toBe("typesafe/jev-1.14");
	if (!(model && speechModel)) {
		throw new Error("Missing seeded model");
	}
	// Keys for OCR-capable providers also make their OCR models selectable.
	const allModels = await db.select().from(aiModel);
	expect(allModels.filter(isOcrRow).map(({ modelId }) => modelId)).toEqual(["mistral-ocr-4-1"]);
	const [defaults] = await db.select().from(aiDefaults);
	expect(defaults).toMatchObject({
		defaultAgentModelId: model.id,
		defaultAgentSupportsAudio: true,
		defaultAgentSupportsDocuments: true,
		defaultDecisionModelId: decisionModel?.id,
		defaultFileImageModelId: model.id,
		defaultSpeechToTextModelId: speechModel.id,
		defaultStandardSupportsAgent: true,
		defaultStandardSupportsAudio: true,
		defaultStandardSupportsDocuments: true,
		defaultTextModelId: model.id,
		defaultTextReasoningEffort: "minimal",
	});
	await db
		.update(aiDefaults)
		.set({ defaultStandardSupportsAudio: false, defaultTextReasoningEffort: "high" });
	await seedDatabase(db);
	expect(await selectProviders(db)).toHaveLength(5);
	expect(await selectModels(db)).toHaveLength(3);
	expect(await db.select().from(user)).toHaveLength(1);
	expect(await db.select().from(template)).toHaveLength(5);
	const [preserved] = await db.select().from(aiDefaults);
	expect(preserved.defaultStandardSupportsAudio).toBe(false);
	expect(preserved.defaultTextReasoningEffort).toBe("high");
});

test("skips absent keys and adds providers after snapshot/user seeding", async () => {
	const { db } = await startTestServer("database-seed-activation");
	process.env.OPENROUTER_API_KEY = "orb-placeholder";
	process.env.ANTHROPIC_API_KEY = " ";
	process.env.openai_api_key = "lowercase-openai";
	process.env.MDSCRIBE_SKIP_AI_SEED = "1";
	await seedDatabase(db);
	expect(await selectProviders(db)).toHaveLength(0);
	delete process.env.MDSCRIBE_SKIP_AI_SEED;
	await seedDatabase(db);
	const [openai] = await selectProviders(db);
	expect(openai.name).toBe("OpenAI");
	expect(await decrypt(openai.apiKey ?? "")).toBe("lowercase-openai");
	expect(await selectModels(db)).toHaveLength(0);
	expect(await db.select().from(aiDefaults)).toHaveLength(0);
	await db
		.insert(aiProvider)
		.values({ id: "existing-openrouter", name: "OpenRouter", protocol: "openrouter" });
	await db.insert(aiDefaults).values({ id: "global" });
	process.env.openrouter_api_key = "lowercase-openrouter";
	seedState.seeded = false;
	await seedDatabase(db);
	expect(await selectProviders(db)).toHaveLength(2);
	const seededModels = await selectModels(db);
	const model = seededModels.find(({ modelId }) => modelId === "google/gemini-3.8-flash");
	if (!model) {
		throw new Error("Seeded Gemini model is missing");
	}
	expect(model.providerId).toBe("existing-openrouter");
	const [defaults] = await db.select().from(aiDefaults);
	expect(defaults.defaultTextModelId).toBe(model.id);
	expect(defaults.defaultStandardSupportsAgent).toBe(true);
	expect(await db.select().from(user)).toHaveLength(1);
});

test("makes Corti selectable from its API client without making it a default", async () => {
	const { db } = await startTestServer("database-seed-corti");
	process.env.CORTI_CLIENT_ID = "mdscribe-client";
	process.env.CORTI_CLIENT_SECRET = " client-secret ";
	process.env.CORTI_ENVIRONMENT = "us";
	await seedDatabase(db);
	const providers = await db.select().from(aiProvider);
	const provider = providers.find(({ protocol }) => protocol === "corti");
	expect(provider).toMatchObject({
		baseUrl: "https://api.us.corti.app/v2",
		options: { clientId: "mdscribe-client" },
	});
	expect(await decrypt(provider?.apiKey ?? "")).toBe("client-secret");
	const models = await db.select().from(aiModel);
	expect(models.filter(({ providerId }) => providerId === provider?.id)).toMatchObject([
		{ kind: "transcription", modelId: "corti-transcripts" },
	]);
	expect(await db.select().from(aiDefaults)).toHaveLength(0);
});

test("no credentials needs no encryption secret, but a provided key does", async () => {
	const { db } = await startTestServer("database-seed-secret");
	delete process.env.BETTER_AUTH_SECRET;
	await seedDatabase(db);
	expect(await selectProviders(db)).toHaveLength(0);
	process.env.OPENAI_API_KEY = "test-openai";
	await expect(seedDatabase(db)).rejects.toThrow("BETTER_AUTH_SECRET");
	expect(await selectProviders(db)).toHaveLength(0);
});

test("retires the old test OCR service without removing manually configured providers", async () => {
	const { db } = await startTestServer("database-seed-retired-ocr");
	await db.insert(aiProvider).values([
		{ id: "dev-paddleocr-provider", name: "PaddleOCR (local)", protocol: "ocr-http" },
		{ id: "custom-ocr", name: "Custom OCR", protocol: "ocr-http" },
	]);
	await db.insert(aiModel).values([
		{
			displayName: "Test OCR",
			id: "dev-paddleocr-model",
			modelId: "ocr",
			providerId: "dev-paddleocr-provider",
		},
		{ displayName: "Custom OCR", id: "custom-model", modelId: "ocr", providerId: "custom-ocr" },
	]);
	await db.insert(aiDefaults).values({
		defaultFileImageModelId: "dev-paddleocr-model",
		defaultTextModelId: "custom-model",
		id: "global",
	});
	process.env.MDSCRIBE_SKIP_AI_SEED = "1";
	await seedDatabase(db);
	await seedDatabase(db);
	const providers = await db.select().from(aiProvider);
	const models = await db.select().from(aiModel);
	expect(providers.map(({ id }) => id)).toEqual(["custom-ocr"]);
	expect(models.map(({ id }) => id)).toEqual(["custom-model"]);
	const [defaults] = await db.select().from(aiDefaults);
	expect(defaults.defaultFileImageModelId).toBeNull();
	expect(defaults.defaultTextModelId).toBe("custom-model");
});
