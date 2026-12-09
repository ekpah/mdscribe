/**
 * A context plugin's contribution to one request. Core appends every `system`
 * after its own system prompt and every `context` to the text context, so the
 * model gets instructions and text, never the plugin's source.
 */
export interface ContextPluginPromptPart {
	context: string;
	system?: string;
}

/**
 * The headless part of a context plugin (architecture §5.2): it turns its
 * source into text on its own endpoints and hands Core only the prompt part.
 * `models` names the default slots it needs, mapped onto `AiDefaults` until
 * plugin config moves into a file.
 */
export interface ContextPlugin<Source> {
	id: string;
	models: Record<string, { kind: "ocr" | "speech-to-text" }>;
	/** Citation address prefix, such as `audio://`. */
	prefix: string;
	prompt: (sources: Source) => ContextPluginPromptPart | null;
	title: string;
}

export const defineContextPlugin = <Source>(plugin: ContextPlugin<Source>) => plugin;
