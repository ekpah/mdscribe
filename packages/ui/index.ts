/**
 * The screens of MDScribe as React components: the template library and editor, the letter
 * page with its Quellen box, and the inline inputs that fill a template in its text. They
 * know neither users, nor a server, nor a framework: the host decides who may see a page,
 * passes in the data, the case and the calls that save templates, and may route the links
 * between pages through `NavigationProvider` (`@mdscribe/ui/next` for Next.js).
 */
export { ImportTemplates } from "./import-templates";
export type { ImportResult } from "./import-templates";
export { TemplateLibraryActions } from "./library-actions";
export { LetterPage } from "./letter-page";
export type { LetterValues, TemplateLink } from "./letter-page";
export { NavigationProvider } from "./navigation";
export type { Navigation } from "./navigation";
export type { SourcePanel } from "./sources-panel";
export { TemplateEditor } from "./template-editor";
export type { TemplateFields } from "./template-editor";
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
