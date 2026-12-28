"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Card } from "@repo/design-system/components/ui/card";
import { ScrollArea } from "@repo/design-system/components/ui/scroll-area";
import { cn } from "@repo/design-system/lib/utils";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";

import { tagEditorNodes } from "../tags/catalog";
import { TagInspectorHelp } from "./help-content";
import type { SelectedMarkdocTag } from "./use-selected-markdoc-tag";
import { useSelectedMarkdocTag } from "./use-selected-markdoc-tag";

export type { Editor as TagInspectorEditor } from "@tiptap/react";

export const TagPanelBody = ({
	editor,
	selectedTag,
}: {
	editor: Editor;
	selectedTag: SelectedMarkdocTag;
}) => {
	const Panel = tagEditorNodes[selectedTag.kind]?.Panel;
	return Panel ? (
		<Panel
			editor={editor}
			node={selectedTag.node}
			pos={selectedTag.pos}
			selectPrimary={selectedTag.selectPrimary}
		/>
	) : null;
};

/**
 * Figma-style properties sidebar for the template editor: shows tag help when
 * nothing is selected and the selected tag's properties otherwise.
 */
export const TagInspector = ({
	className,
	editor,
}: {
	className?: string;
	editor: Editor | null;
}) => {
	const { clearSelectedTag, selectedTag } = useSelectedMarkdocTag(editor);
	const meta = selectedTag ? tagEditorNodes[selectedTag.kind] : null;

	return (
		<Card className={cn("flex h-full flex-col overflow-hidden", className)}>
			{selectedTag && meta && editor ? (
				<>
					<div className="flex shrink-0 items-center gap-2.5 border-b px-4 py-3">
						<span
							className={cn(
								"flex h-7 w-7 items-center justify-center rounded-sm",
								meta.iconWrapClassName,
							)}
						>
							<meta.icon className={cn("h-4 w-4", meta.iconClassName)} />
						</span>
						<div className="min-w-0">
							<p className="font-semibold text-sm leading-tight">{meta.label}-Tag</p>
							<p className="text-muted-foreground text-xs">Eigenschaften</p>
						</div>
						<Button
							aria-label="Eigenschaften schließen"
							className="ml-auto h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
							onClick={clearSelectedTag}
							size="icon"
							variant="ghost"
						>
							<X className="h-4 w-4" />
						</Button>
					</div>
					<ScrollArea className="min-h-0 flex-1">
						<div className="p-4">
							<TagPanelBody
								editor={editor}
								key={`${selectedTag.kind}-${selectedTag.pos}`}
								selectedTag={selectedTag}
							/>
						</div>
					</ScrollArea>
				</>
			) : (
				<ScrollArea className="min-h-0 flex-1">
					<div className="p-4">
						<TagInspectorHelp />
					</div>
				</ScrollArea>
			)}
		</Card>
	);
};
