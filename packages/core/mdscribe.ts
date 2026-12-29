import type { TemplateLanguage } from "markdoc-md/config";

import { loadConfig, resolveModel } from "./config";
import type { ConfigurablePlugin } from "./config";
import { fill } from "./fill";
import type { FillOptions } from "./fill";

/**
 * One MDScribe install: its `mdscribe.json`, the plugins that file configures and the language
 * its templates are written in. Everything on the server that reads a template goes through it,
 * so checking, filling and the pages agree on the tags.
 */
export const createMdscribe = async ({
	config: path,
	plugins,
	templateLanguage,
}: {
	/** Path of `mdscribe.json`. */
	config: string;
	plugins?: ConfigurablePlugin<unknown>[];
	templateLanguage: TemplateLanguage;
}) => {
	const config = await loadConfig(path, plugins);
	return {
		/**
		 * What must be fixed before a template is saved, in German; empty when it is fine.
		 * Templates that are already stored still open and fill.
		 */
		checkTemplate: (content: string): string[] => [
			...new Set(
				templateLanguage
					.validate(content)
					.filter(({ severity }) => severity === "error")
					.map(templateLanguage.message),
			),
		],
		config,
		/** `fill` with the configured model. */
		fill: (options: Omit<FillOptions, "model" | "templateLanguage">) =>
			fill({ ...options, model: resolveModel(config, config.model), templateLanguage }),
	};
};
