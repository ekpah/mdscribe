import type { CitationRequest } from "markdoc-md/citations";

/** Who set a field's value: typed, suggested by the AI, or suggested and then kept. */
export type InputSource = "ai" | "ai-confirmed" | "manual";

/** A value proposed for a field, such as by an AI fill, with where it came from. */
interface SuggestedValue {
	citations?: CitationRequest[];
	value: string | number | boolean;
	source?: "ai" | "note" | "document" | "prefill";
	label?: string;
}

/** What the host knows about one field beyond its value. */
export interface FieldState {
	source?: InputSource;
	suggestion?: SuggestedValue;
	suggestionLabel?: string;
	/** Sources of the value currently in use; only AI values have them. */
	citations?: CitationRequest[];
}
