import { convert } from "html-to-text";
import type { TemplateLanguage } from "markdoc-md/config";
import { DynamicMarkdocRenderer, useCalcTag, useInfoTag } from "markdoc-md/react";
import type { CalcProps, InfoProps, VariableValue } from "markdoc-md/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { letterPieces, letterVariables, shownValues } from "./case";
import type { TagValues } from "./case";
import type { LetterText } from "./plugins";

/**
 * The letter as it reads now, for the model: rendered by markdoc-md's components like the letter
 * page, then read as text. markdoc-md renders values only through React, so this is the one way
 * to get the same text as the page. Old AI texts stand in `<ki>`, so the model can tell them
 * from the clinician's.
 */

const MISSING = "…";

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({
	options: { uppercase: false },
	selector,
}));

const toText = (html: string) =>
	convert(html, {
		preserveNewlines: true,
		selectors: [
			...HEADINGS,
			{ format: "dataTable", options: { uppercaseHeaderCells: false }, selector: "table" },
			{ options: { ignoreHref: true }, selector: "a" },
			{ format: "skip", selector: "img" },
		],
		wordwrap: false,
	}).trim();

/** A value as the letter shows it, numbers with a decimal comma as in the template. */
const asText = (display: VariableValue, props: { renderUnit?: boolean; unit?: string }) =>
	display === undefined || display === ""
		? MISSING
		: `${typeof display === "number" ? String(display).replace(".", ",") : display}${
				props.renderUnit && props.unit ? ` ${props.unit}` : ""
			}`;

/** An `info` tag as the letter shows it, with a mark where it has no value yet. */
const Info = (props: InfoProps) => asText(useInfoTag(props).display, props);

/** A calculation as the letter shows it. */
const Calc = (props: CalcProps) => asText(useCalcTag(props).display, props);

/** Each part of the letter except the asides; empty while no tag has a value. */
export const letterText = (
	content: string,
	values: TagValues,
	{ config }: Pick<TemplateLanguage, "config">,
): LetterText[] => {
	const shown = Object.fromEntries(
		Object.entries(shownValues(values)).filter(([, { value }]) => value !== ""),
	);
	if (Object.keys(shown).length === 0) {
		return [];
	}
	const variables = letterVariables(content, shown, { config });
	const LetterAi = ({ name }: { name: string }) => {
		const text = shown[name];
		if (!text) {
			return MISSING;
		}
		return text.origin === "ai" ? `<ki>${text.value}</ki>` : String(text.value);
	};
	const letterConfig = {
		...config,
		tags: {
			...config.tags,
			ai: {
				attributes: { inline: { type: Boolean }, name: { required: true, type: String } },
				render: "LetterAi",
				selfClosing: true,
			},
		},
	};
	return letterPieces(content)
		.filter((piece) => !piece.aside)
		.map((piece) => ({
			...(piece.id === undefined ? {} : { id: piece.id, title: piece.title }),
			text: toText(
				renderToStaticMarkup(
					createElement(DynamicMarkdocRenderer, {
						className: "",
						components: { Calc, Info, LetterAi, Score: Calc },
						config: letterConfig,
						layout: "template",
						markdocContent: piece.markdoc,
						variables,
					}),
				),
			),
		}));
};
