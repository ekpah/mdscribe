/** One excerpt behind cited text: the source URL and, optionally, the quoted passage. */
export interface CitationRequest {
	quote?: string;
	source: string;
}

export const MAX_CITATION_QUOTE_LENGTH = 4000;
