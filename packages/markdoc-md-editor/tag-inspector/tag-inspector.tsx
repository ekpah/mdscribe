"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Card } from "@repo/design-system/components/ui/card";
import { ScrollArea } from "@repo/design-system/components/ui/scroll-area";
import { cn } from "@repo/design-system/lib/utils";
import type { Editor } from "@tiptap/react";
import type { LucideIcon } from "lucide-react";
import {
	Calculator,
	ChevronsDownUp,
	Code2,
	CornerDownRight,
	GitBranch,
	Info,
	List,
	X,
} from "lucide-react";

import { CaseTagPanel } from "../tags/branching/case-tag-panel";
import { ConditionTagPanel } from "../tags/branching/condition-tag-panel";
import { SwitchTagPanel } from "../tags/branching/switch-tag-panel";
import { CalcTagPanel } from "../tags/calc/calc-tag-panel";
import { DetailsTagPanel } from "../tags/details/details-tag-panel";
import { InfoTagPanel } from "../tags/info/info-tag-panel";
import { ListTagPanel } from "../tags/list/list-tag-panel";
import { TagInspectorHelp } from "./help-content";
import type { MarkdocTagKind, SelectedMarkdocTag } from "./use-selected-markdoc-tag";
import { useSelectedMarkdocTag } from "./use-selected-markdoc-tag";

export type { Editor as TagInspectorEditor } from "@tiptap/react";

export const TAG_PANEL_META: Record<
	MarkdocTagKind,
	{ icon: LucideIcon; iconClassName: string; iconWrapClassName: string; label: string }
> = {
	calcTag: {
		icon: Calculator,
		iconClassName: "text-solarized-orange",
		iconWrapClassName: "bg-solarized-orange/15",
		label: "Calc",
	},
	caseTag: {
		icon: CornerDownRight,
		iconClassName: "text-solarized-cyan",
		iconWrapClassName: "bg-solarized-cyan/15",
		label: "Case",
	},
	conditionTag: {
		icon: GitBranch,
		iconClassName: "text-solarized-cyan",
		iconWrapClassName: "bg-solarized-cyan/15",
		label: "Condition",
	},
	detailsTag: {
		icon: ChevronsDownUp,
		iconClassName: "text-solarized-violet",
		iconWrapClassName: "bg-solarized-violet/15",
		label: "Details",
	},
	infoTag: {
		icon: Info,
		iconClassName: "text-solarized-blue",
		iconWrapClassName: "bg-solarized-blue/15",
		label: "Info",
	},
	listTag: {
		icon: List,
		iconClassName: "text-solarized-yellow",
		iconWrapClassName: "bg-solarized-yellow/15",
		label: "Liste",
	},
	switchTag: {
		icon: Code2,
		iconClassName: "text-solarized-green",
		iconWrapClassName: "bg-solarized-green/15",
		label: "Switch",
	},
};

export const TagPanelBody = ({
	editor,
	selectedTag,
}: {
	editor: Editor;
	selectedTag: SelectedMarkdocTag;
}) => {
	switch (selectedTag.kind) {
		case "calcTag":
			return (
				<CalcTagPanel
					editor={editor}
					node={selectedTag.node}
					pos={selectedTag.pos}
					selectPrimary={selectedTag.selectPrimary}
				/>
			);
		case "caseTag":
			return <CaseTagPanel editor={editor} node={selectedTag.node} pos={selectedTag.pos} />;
		case "conditionTag":
			return <ConditionTagPanel editor={editor} node={selectedTag.node} pos={selectedTag.pos} />;
		case "detailsTag":
			return (
				<DetailsTagPanel
					editor={editor}
					node={selectedTag.node}
					pos={selectedTag.pos}
					selectPrimary={selectedTag.selectPrimary}
				/>
			);
		case "infoTag":
			return (
				<InfoTagPanel
					editor={editor}
					node={selectedTag.node}
					pos={selectedTag.pos}
					selectPrimary={selectedTag.selectPrimary}
				/>
			);
		case "listTag":
			return (
				<ListTagPanel
					editor={editor}
					node={selectedTag.node}
					pos={selectedTag.pos}
					selectPrimary={selectedTag.selectPrimary}
				/>
			);
		case "switchTag":
			return (
				<SwitchTagPanel
					editor={editor}
					node={selectedTag.node}
					pos={selectedTag.pos}
					selectPrimary={selectedTag.selectPrimary}
				/>
			);
		default:
			return null;
	}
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
	const meta = selectedTag ? TAG_PANEL_META[selectedTag.kind] : null;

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
