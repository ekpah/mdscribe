"use client";

/**
 * The inline inputs of a template page: fields, choices, conditions and calculations
 * edited where they stand in the text. The host keeps the values and passes them through
 * `InlineFieldsProvider`. Copied from `apps/app/app/_components/markdoc-inline-inputs`;
 * `apps/app` keeps its own copy until MDScribe Cloud switches to `@mdscribe/ui`.
 */

import type { MarkdocComponentMap } from "markdoc-md/react";

import { InlineCalc } from "./calc-tag";
import { InlineCondition } from "./condition-tag";
import { InlineInfo } from "./info-tag";
import { InlineSwitch } from "./switch-tag";

/**
 * All inline inputs at once: `<DynamicMarkdocRenderer components={inlineInputs} />`. A partial
 * map, so every other tag keeps markdoc-md's default renderer.
 */
export const inlineInputs: MarkdocComponentMap = {
	Calc: InlineCalc,
	Condition: InlineCondition,
	Info: InlineInfo,
	Score: InlineCalc,
	Switch: InlineSwitch,
};

export { copyInlineSelection } from "./copy-selection";
export { InlineEditingScope, InlineFieldsProvider } from "./field-state";
export type { InlineFields } from "./field-state";
export { copyToClipboard, getRenderedClipboardContent } from "./rendered-clipboard";
