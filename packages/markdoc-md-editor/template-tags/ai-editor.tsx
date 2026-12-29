"use client";

import { Badge } from "@repo/design-system/components/ui/badge";
import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { createTagCatalog } from "markdoc-md/config";

import type { MarkdocEditorPlugin } from "../plugins";
import { ai } from "./ai";
import { AiBlockTag, AiTag } from "./ai-tag";

const Toolbar = ({
	editor,
	tagButtonClassName,
}: {
	editor: Editor;
	tagButtonClassName: string;
}) => {
	const state = useEditorState({
		editor,
		selector: ({ editor: current }) => ({
			aiActive: current.isActive("aiTag"),
			canToggleAi: current.can().toggleAiTag(),
		}),
	});
	return (
		<Button
			aria-pressed={state.aiActive}
			className={cn(
				tagButtonClassName,
				"bg-solarized-magenta hover:bg-solarized-magenta/90",
				state.aiActive && "ring-2 ring-solarized-magenta/40 ring-offset-1",
			)}
			disabled={!state.canToggleAi}
			onClick={() => editor.chain().focus().toggleAiTag().run()}
			size="sm"
			title="KI-Anweisung: wird befolgt, aber nicht ausgegeben. Auch ((…)) tippen."
			type="button"
			variant="ghost"
		>
			<span>KI</span>
		</Button>
	);
};

const Help = () => (
	<div className="space-y-3 rounded-lg bg-solarized-magenta/5 p-3">
		<div className="space-y-1.5">
			<div className="flex items-center gap-2">
				<Badge
					className="border-solarized-magenta bg-solarized-magenta/10 font-mono text-solarized-magenta text-xs"
					variant="outline"
				>
					{"{% ai %}…{% /ai %}"}
				</Badge>
				<span className="font-medium text-xs">KI-Anweisungen</span>
			</div>
			<p className="text-muted-foreground text-xs leading-relaxed">
				Anweisungen an die KI, etwa wie ein Absatz formuliert wird. Tippen Sie{" "}
				<code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">((Anweisung))</code> oder
				nutzen Sie den „KI“-Knopf: Der Text wird zur KI-Anweisung. Sie ist ausgegraut sichtbar, wird
				beim Generieren befolgt und beim Kopieren entfernt.
			</p>
		</div>
	</div>
);

/** The `ai` tag in the template editor: a mark, a block form, the "KI" button and its help. */
export const aiEditor: MarkdocEditorPlugin = {
	Help,
	Toolbar,
	extensions: [AiTag, AiBlockTag],
	renderers: {
		// Block form keeps its tags on their own lines, so its paragraphs stay one instruction.
		ai: (element, innerContent) =>
			element.hasAttribute("block")
				? `{% ai %}\n${innerContent}{% /ai %}\n\n`
				: `{% ai %}${innerContent}{% /ai %}`,
	},
	tags: createTagCatalog([ai]).tags,
};
