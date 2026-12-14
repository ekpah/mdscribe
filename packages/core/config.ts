import { readFile } from "node:fs/promises";

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { z } from "zod";

/**
 * One install's configuration, read from `mdscribe.json`. Core owns `model` and
 * `providers`; each plugin owns `plugins.<id>` and validates it with its own schema.
 * Keys never appear here: a provider names the environment variable that holds its key.
 */

/** A model as `provider/model`, such as `klinik/medgemma`. */
export const modelRefSchema = z
	.string()
	.regex(/^[\w.-]+\/\S+$/u, 'Expected "provider/model", such as "klinik/medgemma"');

const providerSchema = z
	.object({
		/** Environment variable with the API key; omit for endpoints without a key. */
		apiKeyEnv: z.string().min(1).optional(),
		baseURL: z.url(),
		headers: z.record(z.string(), z.string()).optional(),
		type: z.literal("openai-compatible"),
	})
	.strict();

const coreConfigSchema = z
	.object({
		$schema: z.string().optional(),
		/** The standard drafting model. */
		model: modelRefSchema,
		plugins: z.record(z.string(), z.unknown()).default({}),
		providers: z
			.record(z.string().regex(/^[\w.-]+$/u), providerSchema)
			.refine((providers) => Object.keys(providers).length > 0, "Add at least one provider"),
	})
	.strict();

export type MdscribeConfig = z.infer<typeof coreConfigSchema>;

/** What a plugin declares so Core can check its part of the config. */
export interface ConfigurablePlugin<Settings> {
	id: string;
	settings: z.ZodType<Settings>;
}

export class ConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConfigError";
	}
}

const describeIssues = (error: z.ZodError, prefix: string): string =>
	error.issues
		.map((issue) => `- ${[prefix, ...issue.path].filter(Boolean).join(".")}: ${issue.message}`)
		.join("\n");

const splitModelRef = (ref: string): [providerId: string, modelId: string] => {
	const slash = ref.indexOf("/");
	return [ref.slice(0, slash), ref.slice(slash + 1)];
};

/**
 * Checks a parsed `mdscribe.json`: Core's part, every plugin's part, and that
 * the standard model names a configured provider. Unknown plugin ids are errors,
 * so a typo does not silently switch a plugin off.
 */
export const parseConfig = (
	input: unknown,
	plugins: ConfigurablePlugin<unknown>[] = [],
): MdscribeConfig => {
	const core = coreConfigSchema.safeParse(input);
	if (!core.success) {
		throw new ConfigError(`Invalid mdscribe.json:\n${describeIssues(core.error, "")}`);
	}
	const config = core.data;
	const problems: string[] = [];
	const [providerId] = splitModelRef(config.model);
	if (!config.providers[providerId]) {
		problems.push(`- model: provider "${providerId}" is not in "providers"`);
	}
	const known = new Set(plugins.map((plugin) => plugin.id));
	for (const id of Object.keys(config.plugins)) {
		if (!known.has(id)) {
			problems.push(`- plugins.${id}: unknown plugin`);
		}
	}
	for (const plugin of plugins) {
		const settings = plugin.settings.safeParse(config.plugins[plugin.id] ?? {});
		if (settings.success) {
			config.plugins[plugin.id] = settings.data;
		} else {
			problems.push(describeIssues(settings.error, `plugins.${plugin.id}`));
		}
	}
	if (problems.length > 0) {
		throw new ConfigError(`Invalid mdscribe.json:\n${problems.join("\n")}`);
	}
	return config;
};

/** Reads and checks `mdscribe.json`. */
export const loadConfig = async (
	path: string,
	plugins: ConfigurablePlugin<unknown>[] = [],
): Promise<MdscribeConfig> => {
	let text: string;
	try {
		text = await readFile(path, "utf-8");
	} catch (error) {
		throw new ConfigError(`Cannot read ${path}: ${(error as Error).message}`);
	}
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch (error) {
		throw new ConfigError(`${path} is not valid JSON: ${(error as Error).message}`);
	}
	return parseConfig(json, plugins);
};

/** A plugin's checked settings from a config that `parseConfig` accepted. */
export const pluginSettings = <Settings>(
	config: MdscribeConfig,
	plugin: ConfigurablePlugin<Settings>,
): Settings => plugin.settings.parse(config.plugins[plugin.id] ?? {});

/** The chat model behind `provider/model`, with its key read from the environment. */
export const resolveModel = (
	config: MdscribeConfig,
	ref: string,
	env: Record<string, string | undefined> = process.env,
): LanguageModel => {
	const [providerId, modelId] = splitModelRef(ref);
	const provider = config.providers[providerId];
	if (!provider) {
		throw new ConfigError(`Model "${ref}": provider "${providerId}" is not configured`);
	}
	const apiKey = provider.apiKeyEnv ? env[provider.apiKeyEnv] : undefined;
	if (provider.apiKeyEnv && !apiKey) {
		throw new ConfigError(`Model "${ref}": environment variable ${provider.apiKeyEnv} is not set`);
	}
	return createOpenAICompatible({
		apiKey,
		baseURL: provider.baseURL,
		headers: provider.headers,
		name: providerId,
	}).chatModel(modelId);
};
