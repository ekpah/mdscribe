"use client";

import { setupEditor } from "markdoc-md-editor/plugins";
import { aiEditor } from "markdoc-md-editor/template-tags/ai-editor";

import { templateLanguage } from "./config";

/** The app's tags in the template editor, one plugin per tag. */
export const templateTagEditors = [aiEditor];

setupEditor({ plugins: templateTagEditors, templateLanguage });
