import { Tag } from "@markdoc/markdoc";
import type { Config, Node } from "@markdoc/markdoc";

import { defineTag } from "../../markdoc-config/define-tag";
import { readLineFlow } from "../../render/utils/line-flow";

/**
 * Label rendered for a `details` tag without a `summary`, matching the label
 * GitHub's rendering falls back to. Kept here so the React component and the
 * editor node view cannot drift apart.
 */
export const DEFAULT_DETAILS_SUMMARY = "Details";

/** GitHub-style collapsed section. Renders native <details>/<summary>. */
export default defineTag({
	attributes: {
		// Matches GitHub's `<details open>`: expands the section by default.
		open: { default: false, type: Boolean },
		// Optional label; rendering falls back to DEFAULT_DETAILS_SUMMARY.
		summary: { required: false, type: String },
	},
	authoring:
		'{% details summary="Laborwerte" open=true %} ... {% /details %} wraps content in a collapsible section. summary is optional (the label falls back to "Details"), open defaults to false, and the opening and closing tags each need their own line. The body accepts Markdown and other tags, and sections can be nested. The summary reads like a normal line: write the section directly below or above a line (no blank line) to continue that block without a paragraph gap, e.g. a line per year where years with more information become a details section; a blank line keeps the paragraph gap.',
	// Rich block content, including nested template tags.
	content: [
		"blockquote",
		"comment",
		"fence",
		"heading",
		"hr",
		"inline",
		"item",
		"list",
		"paragraph",
		"table",
		"tag",
		"text",
	],
	description: "A collapsible section with an optional summary line.",
	inline: false,
	// Portable HTML for copies: native <details> with inline styles.
	layout(tag: Tag) {
		const { open, summary } = tag.attributes;
		tag.name = "details";
		tag.attributes = { "data-markdoc-details": "", open, style: { margin: 0 } };
		tag.children.unshift(
			new Tag("summary", { style: { cursor: "pointer" } }, [
				summary?.trim() || DEFAULT_DETAILS_SUMMARY,
			]),
		);
	},
	lineFlow: true,
	name: "details",
	render: "Details",
	selfClosing: false,
	transform(node: Node, config: Config) {
		return new Tag(
			"Details",
			// The line flow comes from the source layout, not from an authored attribute.
			{ ...node.transformAttributes(config), ...readLineFlow(node) },
			node.transformChildren(config),
		);
	},
});
