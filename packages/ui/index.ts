/**
 * MDScribe's React components for hosts that build their own pages: the inline inputs that
 * fill a template in its text, the AI's text in it, and the Quellen box beside it. They know
 * neither users, nor a server, nor a router.
 */
export { AiText } from "./ai-text";
export {
	copyInlineSelection,
	copyToClipboard,
	getRenderedClipboardContent,
	inlineInputs,
} from "./inline-inputs";
export { SourcesPanel } from "./sources-panel";
