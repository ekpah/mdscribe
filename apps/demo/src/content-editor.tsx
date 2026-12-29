import type { Editor } from "@tiptap/react";
import { registerMarkdocEditorPlugin } from "markdoc-md-editor/plugins";
import { TagInspector } from "markdoc-md-editor/tag-inspector/tag-inspector";
import { TagInspectorSheet } from "markdoc-md-editor/tag-inspector/tag-inspector-sheet";
import { aiEditor } from "markdoc-md-editor/template-tags/ai-editor";
import TipTap from "markdoc-md-editor/tip-tap";
import { useState } from "react";

// Without this tag, the editor would drop every `ai` from a template it saves.
registerMarkdocEditorPlugin(aiEditor);

/**
 * A template's text with the selected tag's properties, such as a field's name: beside the
 * text, or on narrower screens in a sheet from the bottom. Loaded only on the editor's page,
 * because it brings TipTap.
 */
const ContentEditor = ({
	content,
	onChange,
}: {
	content: string;
	onChange: (content: string) => void;
}) => {
	const [editor, setEditor] = useState<Editor | null>(null);
	return (
		<>
			<div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
				<div className="min-h-64 min-w-0 rounded-md border">
					<TipTap
						autofocus={false}
						note={content}
						onEditorChange={setEditor}
						setContent={onChange}
					/>
				</div>
				<div className="sticky top-0 h-[min(36rem,calc(100dvh-4rem))] max-xl:hidden">
					<TagInspector editor={editor} />
				</div>
			</div>
			<TagInspectorSheet editor={editor} />
		</>
	);
};

export default ContentEditor;
