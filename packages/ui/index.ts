/**
 * The screens of MDScribe as React components: the dashboard, the template library and
 * pages, AI Scribe, and the inline inputs that fill a template in its text. They know
 * neither users, nor a server, nor a framework: the host decides who may see a page,
 * passes in the data and the calls that save templates or request a draft, and may route
 * the links between pages through `NavigationProvider` (`@mdscribe/ui/next` for Next.js).
 */
export { AiscribeEditor } from "./aiscribe-editor";
export type { DraftRequest } from "./aiscribe-editor";
export { Dashboard } from "./dashboard";
export { ImportTemplates } from "./import-templates";
export type { ImportResult } from "./import-templates";
export { TemplateLibraryActions } from "./library-actions";
export { NavigationProvider } from "./navigation";
export type { Navigation } from "./navigation";
export type { SourcePanel } from "./sources-panel";
export type { TemplateLink } from "./template-breadcrumb";
export { TemplateEditor } from "./template-editor";
export type { TemplateFields } from "./template-editor";
export { TemplateView } from "./template-view";
export {
	copyInlineSelection,
	copyToClipboard,
	getRenderedClipboardContent,
	InlineEditingScope,
	InlineFieldsProvider,
	InlineKeyboardBar,
	inlineInputComponents,
} from "./template-inputs";
export type { FieldState, InlineFields, InputSource } from "./template-inputs";
