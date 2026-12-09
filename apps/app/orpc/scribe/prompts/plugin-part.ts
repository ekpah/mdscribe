import type { ModelMessage } from "ai";

import type { ContextPluginPromptPart } from "@/plugins/context-plugin";

/** Appends text to the last user message, or adds one when there is none. */
export const appendTextToLastUserMessage = (
	messages: ModelMessage[],
	text: string,
): ModelMessage[] => {
	if (!text) {
		return messages;
	}
	const lastUserIndex = messages.findLastIndex((message) => message.role === "user");
	if (lastUserIndex === -1) {
		return [...messages, { content: text, role: "user" }];
	}
	return messages.map((message, index) => {
		if (index !== lastUserIndex || message.role !== "user") {
			return message;
		}
		return typeof message.content === "string"
			? { ...message, content: `${message.content}\n\n${text}` }
			: { ...message, content: [...message.content, { text, type: "text" as const }] };
	});
};

/**
 * Core's plugin hook: the plugin's instructions follow Core's system prompt,
 * its text joins the text context in the last user message.
 */
export const appendPluginPromptPart = (
	messages: ModelMessage[],
	part: ContextPluginPromptPart | null,
): ModelMessage[] => {
	if (!part) {
		return messages;
	}
	const { system } = part;
	let withSystem = messages;
	if (system) {
		const [first, ...rest] = messages;
		withSystem =
			first?.role === "system"
				? [{ ...first, content: `${first.content}\n\n${system}` }, ...rest]
				: [{ content: system, role: "system" }, ...messages];
	}
	return appendTextToLastUserMessage(withSystem, part.context);
};
