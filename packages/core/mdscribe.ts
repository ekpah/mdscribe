import type { TemplateLanguage } from "markdoc-md/config";

import { loadConfig, resolveModel } from "./config";
import { fill } from "./fill";
import type { FillRequest } from "./fill";
import { createHooks, UserError } from "./plugins";
import type { FileRead, Plugin } from "./plugins";

/**
 * One MDScribe install: its `mdscribe.json`, the plugins that file lists and the language
 * its templates are written in. Everything on the server that reads a template goes through it,
 * so checking, filling and the pages agree on the tags.
 */
export const createMdscribe = async ({
	config: path,
	plugins = [],
	templateLanguage,
}: {
	/** Path of `mdscribe.json`. */
	config: string;
	/** Every plugin the install may use; only those `mdscribe.json` lists run, in its order. */
	plugins?: Plugin[];
	templateLanguage: TemplateLanguage;
}) => {
	const config = await loadConfig(path, plugins);
	const hooks = createHooks(config, plugins);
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
		/** `fill` with the configured model and plugins. */
		fill: (request: FillRequest) =>
			fill(hooks, resolveModel(config, config.model), templateLanguage, request),
		/**
		 * Turns a file into text through `file.read`, for the plugin `plugin`. A message
		 * the user may see arrives as `UserError`, any other plugin failure as `PluginError`.
		 */
		readFile: (read: FileRead): Promise<unknown> =>
			hooks.run("file.read", read, ({ plugin }) => {
				throw new UserError(`Das Plugin „${plugin}“ nimmt keine Dateien an.`);
			}),
	};
};
