"use client";

import { registerMarkdocEditorPlugin } from "markdoc-md-editor/plugins";

import { aiEditor } from "./ai/editor";
import { sectionEditor } from "./section/editor";

/** The app's tags in the template editor, one plugin per tag folder. */
export const templateTagEditors = [aiEditor, sectionEditor];

for (const plugin of templateTagEditors) {
	registerMarkdocEditorPlugin(plugin);
}
