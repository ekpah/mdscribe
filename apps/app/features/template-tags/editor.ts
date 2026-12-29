"use client";

import { registerMarkdocEditorPlugin } from "markdoc-md-editor/plugins";
import { aiEditor } from "markdoc-md-editor/template-tags/ai-editor";

/** The app's tags in the template editor, one plugin per tag folder; `section` comes with markdoc-md-editor. */
export const templateTagEditors = [aiEditor];

for (const plugin of templateTagEditors) {
	registerMarkdocEditorPlugin(plugin);
}
