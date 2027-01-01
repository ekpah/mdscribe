import type { z } from "zod";

import type { TagValues } from "./case";
import type { MdscribeConfig } from "./config";

/**
 * Plugins hook into Core's triggers as middleware: each handler gets the event and `next`, the
 * rest of the chain, and returns its result. The order of `plugins` in `mdscribe.json` is the
 * order of the chain; a plugin that is not listed there does not run. Core's own work is the end
 * of each chain.
 */

/** A piece of the letter as it reads now: a section under its title, or the text between them. */
export interface LetterText {
	id?: string;
	text: string;
	title?: string;
}

/** What a fill knows about the patient. Plugins add their own key, named after their id. */
export interface PatientContext {
	/** The Hintergrundinformationen. */
	background: string;
	/** The letter as it reads now, empty while no tag has a value; old AI texts in `<ki>`. */
	letter: LetterText[];
	/** What each tag holds, by origin, as the case stores it. */
	values: TagValues;
	[pluginId: string]: unknown;
}

/** What a plugin adds to the prompt: a block of the message, instructions, or both. */
export interface PromptPart {
	/** The block, such as `<kontext id="background">…</kontext>`. */
	context?: string;
	/** `core` for Core's blocks. */
	pluginId: string;
	/** Instructions for the system prompt. Left out when `context` is there but empty. */
	system?: string;
}

/** The results of `file.read`, by the id of the plugin that read them. */
export type Files = Record<string, unknown[]>;

export interface FileRead {
	file: { data: Uint8Array; mimeType: string; name: string };
	/** The plugin the file is for; it answers, every other one passes it on. */
	plugin: string;
	signal?: AbortSignal;
}

/** Every trigger: what goes in and what comes out. */
export interface Triggers {
	/** Turns an uploaded file or recording into text; the browser keeps the result. */
	"file.read": { event: FileRead; result: unknown };
	/** Builds the patient context of one fill; plugins add to it, replace or empty it. */
	"context.patient.create": {
		event: { context: PatientContext; files: Files };
		result: PatientContext;
	};
	/** Puts the blocks of the message together; Core's come first. */
	"prompt.create": {
		event: { context: PatientContext; parts: PromptPart[] };
		result: PromptPart[];
	};
}

export type Trigger = keyof Triggers;
type Event<T extends Trigger> = Triggers[T]["event"];
type Result<T extends Trigger> = Triggers[T]["result"];

/** What a handler gets first: the install and its plugin's own settings. */
export interface PluginApi<Settings> {
	config: MdscribeConfig;
	settings: Settings;
}

export type Handler<T extends Trigger, Settings = unknown> = (
	mdscribe: PluginApi<Settings>,
	e: Event<T>,
	next: (e: Event<T>) => Promise<Result<T>>,
) => Result<T> | Promise<Result<T>>;

// oxlint-disable-next-line typescript/no-explicit-any -- A list of plugins holds each with its own settings.
export interface Plugin<Settings = any> {
	id: string;
	/** Checks the plugin's part of `mdscribe.json`, `plugins.<id>`. */
	settings: z.ZodType<Settings>;
	/** Hooks the plugin in; called once when the install opens. */
	register?: (on: <T extends Trigger>(trigger: T, handler: Handler<T, Settings>) => void) => void;
}

/** A problem the user can act on, such as a file that is too large; its message may be shown. */
export class UserError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "UserError";
	}
}

/**
 * Any other failure inside a plugin's handler, also one that returned nothing or called `next`
 * twice, as a `PluginError` that names the plugin, the trigger and the kind of error, never the
 * cause's text, which may hold patient data.
 */
const pluginError = (plugin: string, problem: string) =>
	Object.assign(new Error(`Das Plugin „${plugin}“ ${problem}.`), { name: "PluginError" });

interface Hook {
	api: PluginApi<unknown>;
	// oxlint-disable-next-line typescript/no-explicit-any -- Each trigger's handler has its own type.
	handler: Handler<any>;
	id: string;
	trigger: Trigger;
}

/** The chains of one install, built from the plugins `mdscribe.json` lists, in its order. */
export const createHooks = (config: MdscribeConfig, plugins: Plugin[]) => {
	const hooks: Hook[] = [];
	const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]));
	for (const id of Object.keys(config.plugins)) {
		const api = { config, settings: config.plugins[id] };
		byId.get(id)?.register?.((trigger, handler) => {
			hooks.push({ api, handler, id, trigger });
		});
	}
	// Errors that came out of `next` already say what went wrong, here or further in.
	const passed = new WeakSet<object>();

	/** Runs a trigger's chain; `base` is Core's own work at its end. */
	const run = <T extends Trigger>(
		trigger: T,
		e: Event<T>,
		base: (e: Event<T>) => Result<T> | Promise<Result<T>>,
	): Promise<Result<T>> => {
		const handlers = hooks.filter((hook) => hook.trigger === trigger);
		const step = async (index: number, event: Event<T>): Promise<Result<T>> => {
			const hook = handlers[index];
			if (!hook) {
				return base(event);
			}
			let result: Result<T> | undefined;
			let called = false;
			const rest = async (next: Event<T>) => {
				try {
					if (called) {
						throw pluginError(hook.id, `hat next bei ${trigger} mehr als einmal aufgerufen`);
					}
					called = true;
					return await step(index + 1, next);
				} catch (error) {
					if (typeof error === "object" && error !== null) {
						passed.add(error);
					}
					throw error;
				}
			};
			try {
				result = await hook.handler(hook.api, Object.freeze(event), rest);
			} catch (error) {
				throw error instanceof UserError ||
					(typeof error === "object" && error !== null && passed.has(error))
					? error
					: pluginError(
							hook.id,
							`ist bei ${trigger} fehlgeschlagen (${error instanceof Error ? error.name : typeof error})`,
						);
			}
			if (result === undefined) {
				throw pluginError(hook.id, `hat bei ${trigger} nichts zurückgegeben`);
			}
			return result;
		};
		return step(0, e);
	};
	return { run };
};

export type Hooks = ReturnType<typeof createHooks>;
