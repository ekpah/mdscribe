import type { AnyExtension } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import { markdocMd } from "markdoc-md/config";
import type { TemplateLanguage } from "markdoc-md/config";
import type { MarkdocTemplateDiagnostic } from "markdoc-md/parse";
import type { ComponentType } from "react";

import { htmlToMarkdoc, renderTipTapHTML } from "./conversion";
import type { HtmlToMarkdocRenderer } from "./conversion";

/**
 * How the editor edits tags a host adds to its template language: the Tiptap nodes
 * or marks, and how their editor elements are written back.
 */
export interface MarkdocEditorPlugin {
	/** Names of the tags it edits. */
	tags: readonly string[];
	/** Tiptap nodes and marks that edit the tags. */
	extensions: AnyExtension[];
	/** Writes each editor element back to Markdoc, keyed by lowercase element name. */
	renderers: Partial<Record<string, HtmlToMarkdocRenderer>>;
	/** Toolbar buttons, shown after the built-in tag buttons. */
	Toolbar?: ComponentType<{ editor: Editor; tagButtonClassName: string }>;
	/** Shown below the text, e.g. a button that appends a block. */
	Footer?: ComponentType<{ editor: Editor }>;
	/** Help shown in the tag inspector. */
	Help?: ComponentType;
}

let language: TemplateLanguage = markdocMd();
let plugins: readonly MarkdocEditorPlugin[] = [];

/**
 * Sets the language every editor of the page edits, and the editor parts of the host's own
 * tags. The editor drops tags it cannot show, so a tag without its part is an error here
 * rather than a loss when a template is saved.
 */
export const setupEditor = (setup: {
	plugins?: readonly MarkdocEditorPlugin[];
	templateLanguage: TemplateLanguage;
}): void => {
	const editable = new Set(setup.plugins?.flatMap(({ tags }) => tags));
	const missing = setup.templateLanguage.tags.find(({ name }) => !editable.has(name));
	if (missing) {
		throw new Error(
			`The template editor has no plugin for the tag '${missing.name}' and would delete it.`,
		);
	}
	language = setup.templateLanguage;
	plugins = setup.plugins ?? [];
};

export const getMarkdocEditorPlugins = (): readonly MarkdocEditorPlugin[] => plugins;

/** Editor HTML of a template, including the host's tags. */
export const toEditorHTML = (markdoc: string): string =>
	renderTipTapHTML(markdoc, { config: language.config });

/** Markdoc of editor HTML, including the host's tags. */
export const toMarkdoc = (html: string): string =>
	htmlToMarkdoc(html, {
		renderers: Object.assign({}, ...plugins.map((plugin) => plugin.renderers)),
	});

/** Template validation, including the host's tags. */
export const validateEditorTemplate = (content: string): MarkdocTemplateDiagnostic[] =>
	language.validate(content);

/** Markdoc names of the host's tags. */
export const getHostTagNames = (): string[] => language.tags.map(({ name }) => name);

/** Render names of the host's tags, i.e. their editor element names. */
export const getHostRenderNames = (): string[] => language.tags.map(({ render }) => render);
