import type { AnyExtension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

/**
 * What the properties panel of a selected tag receives.
 * @public
 */
export interface TagPanelProps {
	editor: Editor;
	node: ProseMirrorNode;
	pos: number;
	/** The tag was just inserted from the toolbar, so its primary input takes focus. */
	selectPrimary: boolean;
}

/** How the tag inspector shows one Tiptap node. */
export interface TagEditorNode {
	/** Header of the properties panel. */
	label: string;
	icon: LucideIcon;
	iconClassName: string;
	iconWrapClassName: string;
	Panel: ComponentType<TagPanelProps>;
	/**
	 * Attributes every mention of the same variable shares, so editing one
	 * mention updates the others. Omit when the node names no shared variable.
	 */
	sharedAttributes?: readonly string[];
}

/**
 * A toolbar button that inserts the tag.
 * @public
 */
export interface TagEditorButton {
	label: string;
	/** Background colors of the button, added to the shared tag-button style. */
	className: string;
	/** Position among the tag buttons, lowest first. */
	order: number;
	title?: string;
	/** Disable the button while the cursor is in a table, where the tag cannot stand. */
	blockOnly?: boolean;
	insert: (editor: Editor) => void;
}

/** Everything the template editor needs to edit the tags of one tag folder. */
export interface TagEditorDefinition {
	/** Tiptap nodes and marks that edit the tags. */
	extensions: AnyExtension[];
	/** Inspector panels, keyed by Tiptap node name. */
	nodes?: Record<string, TagEditorNode>;
	buttons?: TagEditorButton[];
	/**
	 * Markdoc tag names whose pasted source turns into editor tags; their
	 * editor element names are the same names capitalised.
	 */
	pasteTags?: readonly string[];
	/** Shown below the text, e.g. a button that appends a block. */
	Footer?: ComponentType<{ editor: Editor }>;
	/** Help shown in the tag inspector while no tag is selected. */
	Help?: ComponentType;
}

/** Declares a tag folder's editor part (its `index.ts`); `tags/catalog.ts` collects them. */
export const defineTagEditor = (definition: TagEditorDefinition): TagEditorDefinition => definition;
