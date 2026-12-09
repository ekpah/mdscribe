import type { UIMessage } from "ai";

import type { FillInputsContextFile, ScribeAudioInput } from "@/orpc/scribe/types";

export interface TemplateSections {
	content: string;
	examples: string[];
	information: string;
}

export interface TemplateAgentChatInput extends TemplateSections {
	audioFiles?: ScribeAudioInput[];
	contextFiles?: FillInputsContextFile[];
	messages: UIMessage[];
}
